import test from 'node:test';
import assert from 'node:assert/strict';
import { GameHost } from '../src/net/host.js';
import { GameServer, ROOM_IDS } from '../src/net/server.js';
import { NetClient } from '../src/net/client.js';
import { Predictor } from '../src/net/predict.js';
import { SNAP_EVERY, MAX_INFLIGHT, ipLabel } from '../src/net/protocol.js';
import { emptyInput } from '../src/sim/world.js';
import { GAME_VERSION } from '../src/config.js';
import { WEAPONS } from '../src/data/items.js';
import { HEAVY, gunRec, heavyOf } from '../src/audio.js';

// 0.53：連線延遲。伺服器每兩步送一次畫面狀態；送出去還沒收到的太多就先不送（不會越積越延遲）；
// 回報處理到第幾個輸入，加入的人自己的角色先動、再對齊

const CODE = '123456';
const hello = (name = '測試') => JSON.stringify({ t: 'hello', v: GAME_VERSION, code: CODE, name });

function joinHost(h) {
  const box = [];
  const s = h.connect((t) => box.push(JSON.parse(t)), () => {});
  h.message(s, hello());
  return { s, box, snaps: () => box.filter((m) => m.t === 's') };
}

test('伺服器的每一間每兩步送一次畫面狀態；中間那一步的事件、地圖改動跟著下一則送', () => {
  const srv = new GameServer({ seed: 3, code: CODE });
  for (const id of ROOM_IDS) assert.equal(srv.rooms.get(id).snapEvery, SNAP_EVERY);
  const h = new GameHost({ seed: 3, code: CODE, map: 'forest', snapEvery: 2 });
  const a = joinHost(h);
  for (let i = 0; i < 10; i++) h.tick();
  assert.equal(a.snaps().length, 5, '10 步送 5 則');
  assert.deepEqual(a.snaps().map((m) => m.sn), [1, 2, 3, 4, 5], '每一則有編號');
  // 單數步發生的事：下一則一起送
  assert.equal(h.ticks % 2, 0, '現在是送完的那一步');
  h.world.events.push({ type: 'notice', id: a.s.id, text: '單數步的事件' });
  h.world.map.changes.push(7);
  h.tick();
  assert.equal(a.snaps().length, 5, '這一步不送');
  h.tick();
  const last = a.snaps().at(-1);
  assert.ok(last.ev.some((e) => e.type === 'notice' && e.text === '單數步的事件'));
  assert.ok(last.mp.some(([i]) => i === 7));
  // 只開一間測試的時候照舊每一步都送
  const h1 = new GameHost({ seed: 3, code: CODE, map: 'forest' });
  const b = joinHost(h1);
  for (let i = 0; i < 4; i++) h1.tick();
  assert.equal(b.snaps().length, 4);
});

test('網路跟不上：送出去還沒收到的到 MAX_INFLIGHT 則就先不送；收到了再送，中間的事件、地圖改動不會不見；亂報的不收', () => {
  const h = new GameHost({ seed: 9, code: CODE, map: 'forest', snapEvery: 2 });
  const a = joinHost(h);
  for (let i = 0; i < 4; i++) h.tick();
  assert.equal(a.snaps().length, 2);
  h.message(a.s, JSON.stringify({ t: 'p', a: 2 })); // 說收到第 2 則了（從這時候開始照收到的數量送）
  for (let i = 0; i < 80; i++) h.tick();
  assert.equal(a.snaps().at(-1).sn, 2 + MAX_INFLIGHT, '還沒收到的最多 MAX_INFLIGHT 則');
  const n = a.snaps().length;
  h.world.events.push({ type: 'notice', id: a.s.id, text: '等你的時候發生的事' });
  h.world.map.changes.push(11);
  for (let i = 0; i < 6; i++) h.tick();
  assert.equal(a.snaps().length, n, '先不送');
  // 亂報的不收：比送出去的還多、負的、不是整數
  for (const bad of [99999, -1, 1.5, '17', null]) h.message(a.s, JSON.stringify({ t: 'p', a: bad }));
  assert.equal(a.s.got, 2);
  h.message(a.s, JSON.stringify({ t: 'in', i: emptyInput(), q: 0, a: a.snaps().at(-1).sn }));
  h.tick();
  h.tick();
  const last = a.snaps().at(-1);
  assert.equal(a.snaps().length, n + 1, '收到了：繼續送');
  assert.ok(last.ev.some((e) => e.type === 'notice' && e.text === '等你的時候發生的事'), '中間的事件跟著送到');
  assert.ok(last.mp.some(([i]) => i === 11), '中間的地圖改動也是');
  // 從來沒說過收到第幾則的（舊的寫法）照舊一直送
  const b = joinHost(h);
  for (let i = 0; i < 80; i++) h.tick();
  assert.equal(b.snaps().length, 40);
});

test('處理到第幾個輸入送回去（me.aq）；亂的編號不算；子彈從上一次送的位置畫起', () => {
  const h = new GameHost({ seed: 4, code: CODE, map: 'forest', snapEvery: 2 });
  const a = joinHost(h);
  h.tick();
  for (let q = 0; q < 6; q++) {
    h.message(a.s, JSON.stringify({ t: 'in', i: { ...emptyInput(), moveX: 1 }, q }));
    h.tick();
  }
  h.tick();
  assert.equal(a.snaps().at(-1).me.aq, 5);
  h.message(a.s, JSON.stringify({ t: 'in', i: emptyInput(), q: -3 }));
  h.message(a.s, JSON.stringify({ t: 'in', i: emptyInput(), q: 'x' }));
  h.tick();
  h.tick();
  assert.equal(a.snaps().at(-1).me.aq, 5, '沒有編號的輸入不改');
  // 子彈：飛了 5 格、一步 1 格 → 從 2 格前畫起；剛射出去（飛了 0.5 格）→ 從槍口畫起
  const p = h.world.byId.get(a.s.id);
  h.world.bullets.push({ x: p.x + 3, y: p.y, px: p.x + 2, py: p.y, dx: 1, dy: 0, traveled: 5, weapon: 'rifle_ar' });
  h.world.bullets.push({ x: p.x + 1, y: p.y + 1, px: p.x + 0.5, py: p.y + 1, dx: 1, dy: 0, traveled: 0.5, weapon: 'rifle_ar' });
  const snap = h.snapshot(a.s, [], []);
  const [b1, b2] = snap.b.slice(-2);
  assert.ok(Math.abs(b1[2] - (p.x + 1)) < 0.01, '兩步前的位置');
  assert.ok(Math.abs(b2[2] - (p.x + 0.5)) < 0.01, '剛射出去：從槍口');
});

test('加入的人自己的角色先動：照同一套規則走，每一步的位置和房主算出來的一樣（中間有延遲）', () => {
  const LAG = 7; // 單程延遲幾步（大約 120 毫秒）
  const h = new GameHost({ seed: 21, code: CODE, map: 'forest', snapEvery: 2 });
  const toClient = [];
  const toHost = [];
  let now = 0;
  const sess = h.connect((t) => toClient.push([now + LAG, t]), () => {});
  const c = new NetClient({ host: 'x', port: 1, code: CODE, name: '先動', loadout: null, upgrades: null });
  c.ws = { readyState: 1, send: (t) => toHost.push([now + LAG, t]) };
  toHost.push([0, hello('先動')]);
  const pred = new Predictor();
  let seq = -1;
  const predicted = new Map(); // 輸入編號 → 自己先算的位置
  const hostPos = new Map(); // 輸入編號 → 房主處理完那一步的位置
  const deliver = (list, fn) => {
    while (list.length && list[0][0] <= now) fn(list.shift()[1]);
  };
  for (now = 1; now <= 360; now++) {
    deliver(toHost, (t) => h.message(sess, t));
    const before = sess.ackIn;
    h.tick();
    const hp = h.world.byId.get(sess.id);
    if (hp && !hp.sprintMul) Object.assign(hp, { sprintMul: 1.07, staminaRegenMul: 1.3, staminaDelayMul: 0.4 }); // 耐力、健身角（審查後：也要算得一樣）
    if (hp && sess.ackIn !== before) hostPos.set(sess.ackIn, { x: hp.x, y: hp.y });
    deliver(toClient, (t) => c.handle(JSON.parse(t)));
    const w = c.world;
    if (!w) continue;
    if (w.snapSeq !== seq) {
      seq = w.snapSeq;
      pred.reconcile(w, w.ackQ);
    }
    // 先往右跑、再蹲著往下走、再瞄準斜著走、最後停下來
    const k = now % 240;
    const cmd = { ...emptyInput(), moveX: k < 80 ? 1 : k < 140 ? 0 : k < 200 ? -0.7 : 0, moveY: k < 80 ? 0 : k < 200 ? 0.7 : 0, sprint: k < 80, crouchPressed: k === 80 || k === 140, aiming: k >= 140 && k < 200, aimX: 0, aimY: 0 };
    const q = c.sendInput(cmd);
    pred.push(w, q, cmd);
    if (pred.pos) predicted.set(q, { x: pred.pos.x, y: pred.pos.y });
    pred.place(w, 1, 1 / 60); // 畫面（每一幀把差距拉回來一點）
  }
  // 一開始還沒對齊的幾步不算（還沒收到第一則畫面狀態前送的輸入）
  let n = 0;
  let worst = 0;
  for (const [q, pp] of predicted) {
    const hp = hostPos.get(q);
    if (!hp || q < 40) continue;
    n++;
    worst = Math.max(worst, Math.hypot(pp.x - hp.x, pp.y - hp.y));
  }
  assert.ok(n > 200, `比對了 ${n} 步`);
  assert.ok(worst < 0.01, `每一步都和房主一樣（房主送的位置只留三位小數，最多差 ${worst} 格）`);
  // 畫面上的位置：先動的位置（不是房主那邊慢了 2×LAG 步的位置）
  const w = c.world;
  assert.ok(pred.place(w, 1, 0.016));
  assert.ok(Math.abs(w.player.x - pred.pos.x) < 0.5);
  assert.ok(c.sn > 0 && Number.isInteger(w.ackQ));
  assert.ok(sess.got > 0, '用戶端有說收到第幾則');
});

test('先動：被傳送、炸飛（差很多）直接跳過去；差一點點慢慢拉過去；死了、倒地不先動', () => {
  const h = new GameHost({ seed: 22, code: CODE, map: 'forest', snapEvery: 2 });
  const box = [];
  const c = new NetClient({ host: 'x', port: 1, code: CODE, name: 'a', loadout: null, upgrades: null });
  c.ws = { readyState: 1, send: (t) => box.push(t) };
  const sess = h.connect((t) => c.handle(JSON.parse(t)), () => {});
  h.message(sess, hello());
  h.tick();
  h.tick();
  const w = c.world;
  assert.ok(w, '有鏡像世界');
  const pred = new Predictor();
  // 先送一步、房主處理完回來
  const q0 = c.sendInput(emptyInput());
  h.message(sess, box.shift());
  h.tick();
  h.tick();
  assert.equal(w.ackQ, q0);
  pred.reconcile(w, w.ackQ);
  assert.ok(pred.pos);
  // 差一點點（0.4 格）：畫面從原本的位置慢慢拉過去
  pred.pos.x += 0.4;
  pred.reconcile(w, q0);
  assert.ok(Math.abs(pred.err.x - 0.4) < 1e-9, '差距記下來');
  pred.place(w, 1, 0.05);
  assert.ok(pred.err.x < 0.4 && pred.err.x > 0, '慢慢變小');
  // 差很多（傳送）：直接跳過去
  pred.pos.x += 10;
  pred.reconcile(w, q0);
  assert.equal(pred.err.x, 0);
  // 死了：不先動
  w.player.dead = true;
  pred.reconcile(w, q0);
  assert.equal(pred.pos, null);
  assert.equal(pred.place(w, 1, 0.016), false);
  pred.push(w, c.sendInput(emptyInput()), emptyInput());
  assert.equal(pred.pending.length, 0);
});

test('審查後：先不送的時候自己的事件不會被別人的槍聲擠掉；別人的私人事件不留', () => {
  const h = new GameHost({ seed: 9, code: CODE, map: 'forest', snapEvery: 2 });
  const a = joinHost(h);
  const other = joinHost(h);
  for (let i = 0; i < 4; i++) h.tick();
  h.message(a.s, JSON.stringify({ t: 'p', a: 2 }));
  for (let i = 0; i < 80; i++) h.tick(); // 卡住了（不再說收到第幾則）
  const n = a.snaps().length;
  const me = h.world.byId.get(a.s.id);
  h.world.events.push({ type: 'death', id: 999, by: a.s.id, x: me.x, y: me.y, angle: 0, gibbed: false }); // 他打倒的
  h.world.events.push({ type: 'notice', id: a.s.id, text: '給你的' });
  h.world.events.push({ type: 'notice', id: other.s.id, text: '給別人的' });
  for (let k = 0; k < 600; k++) h.world.events.push({ type: 'noise', noise: { x: me.x + 3, y: me.y, radius: 30, kind: 'gun', sourceId: other.s.id } });
  for (let i = 0; i < 6; i++) h.tick();
  assert.equal(a.s.evk.length, 2, '和他有關的另外放');
  assert.ok(a.s.evq.length <= 256 && !a.s.evq.some((e) => e.type === 'notice'), '別人的私人事件不留');
  h.message(a.s, JSON.stringify({ t: 'p', a: a.snaps().at(-1).sn }));
  h.tick();
  h.tick();
  assert.equal(a.snaps().length, n + 1);
  const ev = a.snaps().at(-1).ev;
  assert.ok(ev.slice(0, 256).some((e) => e.type === 'death' && e.by === a.s.id), '他打倒的還在（戰績照算）');
  assert.ok(ev.slice(0, 256).some((e) => e.type === 'notice' && e.text === '給你的'));
  assert.ok(!ev.some((e) => e.text === '給別人的'));
});

test('審查後：走路、體力的倍率送給自己（踩在酸液裡、耐力、健身角、體力回復的延遲），亂的不收', () => {
  const h = new GameHost({ seed: 23, code: CODE, map: 'forest', snapEvery: 2 });
  const c = new NetClient({ host: 'x', port: 1, code: CODE, name: 'a', loadout: null, upgrades: null });
  c.ws = { readyState: 1, send: () => {} };
  const sess = h.connect((t) => c.handle(JSON.parse(t)), () => {});
  h.message(sess, hello());
  h.tick();
  h.tick();
  const p = h.world.byId.get(sess.id);
  Object.assign(p, { zslow: h.world.time + 2, sprintMul: 1.07, staminaRegenMul: 1.3, staminaDelayMul: 0.4, staminaDelay: 0.8 });
  h.tick();
  h.tick();
  const m = c.world.player;
  assert.ok(m.zslow > c.world.time + 1.9 && m.zslow <= c.world.time + 2.01, '踩在酸液裡（還剩幾秒）');
  assert.equal(m.sprintMul, 1.07);
  assert.equal(m.staminaRegenMul, 1.3);
  assert.equal(m.staminaDelayMul, 0.4);
  assert.ok(Math.abs(m.staminaDelay - 0.8) < 0.05);
  // 亂的：限制在合理的範圍
  c.handle({ t: 's', sn: 99, k: 1, tm: c.world.time, me: { i: sess.id, x: m.x, y: m.y, zs: 1e9, sm: 50, rm: -3, dm: 'x', sd: 1e6, bo: { t: 3, f: 0, r: 1e9 } } });
  assert.ok(m.zslow <= c.world.time + 5);
  assert.equal(m.sprintMul, 2);
  assert.equal(m.staminaRegenMul, 0.1);
  assert.equal(m.staminaDelayMul, 1);
  assert.equal(m.staminaDelay, 10);
  assert.equal(m.boost.regen, 5);
});

test('房號、IP 旁邊的複製：IP 註明是哪一種虛擬區網', () => {
  assert.equal(ipLabel('25.12.34.56'), '25.12.34.56（Hamachi）');
  assert.equal(ipLabel('26.1.2.3'), '26.1.2.3（Radmin VPN）');
  assert.equal(ipLabel('100.101.1.2'), '100.101.1.2（Tailscale）');
  assert.equal(ipLabel('100.200.1.2'), '100.200.1.2');
  assert.equal(ipLabel('192.168.1.20'), '192.168.1.20');
});

test('槍聲：大口徑（步槍、機槍、狙擊槍、霰彈槍）更有魄力；手槍、衝鋒槍不變', () => {
  assert.deepEqual(Object.keys(HEAVY).sort(), ['lmg', 'rifle', 'shotgun', 'sniper']);
  for (const [id, w] of Object.entries(WEAPONS)) {
    if (!gunRec(id)) continue;
    if (w.type === 'pistol' || w.type === 'smg') assert.ok(!Object.hasOwn(HEAVY, w.type), id);
    if (['rifle', 'lmg', 'sniper', 'shotgun'].includes(w.type)) assert.ok(Object.hasOwn(HEAVY, w.type), id);
  }
  assert.equal(heavyOf(WEAPONS.sniper_mist), null, '霧中獵槍：槍聲出奇地小，不加');
  assert.ok(heavyOf(WEAPONS.sniper_bolt).vol > heavyOf(WEAPONS.rifle_ar).vol, '0.53.1：狙擊槍比步槍更大聲');
  for (const hv of Object.values(HEAVY)) {
    assert.ok(hv.vol > 1 && hv.sub[3] <= 0.6 && hv.low[2] <= 0.6, '不會大到爆');
    assert.ok(hv.eq.every(([type, f, g]) => ['lowshelf', 'peaking'].includes(type) && f > 0 && g > 0 && g <= 10));
  }
});
