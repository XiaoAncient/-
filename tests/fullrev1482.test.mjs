import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput, removePlayer } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { GAME_VERSION, SIM_HZ } from '../src/config.js';
import { ELITE } from '../src/data/train.js';
import { FOG } from '../src/data/trainmeta.js';
import { newRun, stationSeed, publicRun } from '../src/sim/trainrun.js';
import { inTrain } from '../src/sim/trainloot.js';
import { dealDamage } from '../src/sim/combat.js';
import { makeItem } from '../src/sim/inventory.js';
import { GameHost } from '../src/net/host.js';
import { NetClient } from '../src/net/client.js';

// 1.48.2 全面審查（兩個 agent，整個遊戲從頭到尾）的修正

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));

test('保險：失蹤的只送回還在身上的（先丟給隊友的不送）；活著的不送', () => {
  const w = createWorld(5, null, { players: 2 });
  const [a] = w.players;
  const gun = makeItem(w, 'smg_worn');
  gun.ins = 'r1-1';
  a.weapons[0] = gun;
  const sess = { id: a.id, insTokens: new Set(['r1-1', 'r1-2']) }; // r1-2 那一把先丟給隊友了
  const claim = (s) => GameHost.prototype.claimInsurance.call({ world: w }, s);
  // 失蹤（時間到：沒有屍體）
  a.dead = true;
  a.corpse = undefined;
  assert.deepEqual(claim(sess), ['r1-1'], '只送回身上那一把');
  // 活著的：不送（放棄、斷線在自己那邊照身上還在的算：main.js 的 showDeath）
  a.dead = false;
  assert.deepEqual(claim({ id: a.id, insTokens: new Set(['r1-1']) }), []);
});

test('連線：這一局結束的時候，房主告訴你自己的結果；自己的東西帶著保險的記號', () => {
  const c = new NetClient({ host: 'x', port: 1, code: '1', name: 'A' });
  c.handle({ t: 'end', reason: 'raid', ins: ['r1-1'], res: 'd' });
  assert.equal(c.endRes, 'd');
  const c2 = new NetClient({ host: 'x', port: 1, code: '1', name: 'A' });
  c2.handle({ t: 'end', reason: 'raid', ins: [], res: 'zzz' });
  assert.equal(c2.endRes, null, '亂送的不算');
});

test('連線：拉電閘的提示送給大家；有人斷線不送位置', () => {
  const h = new GameHost({ seed: 87, code: '123456', map: 'forest' });
  const msgs = [];
  const sess = h.connect((t) => msgs.push(JSON.parse(t)), () => {});
  h.message(sess, JSON.stringify({ t: 'hello', v: GAME_VERSION, code: '123456', name: '小明' }));
  const w = msgs.find((m) => m.t === 'w');
  h.world.events.push({ type: 'powerOn', id: -1 });
  for (let i = 0; i < 4; i++) h.tick();
  assert.ok(msgs.some((m) => m.t === 's' && (m.ev ?? []).some((e) => e.type === 'powerOn')), 'powerOn 送到了');
  void w;
  const w2 = createWorld(5, null, { players: 2 });
  const b = w2.players[1];
  w2.events.length = 0;
  removePlayer(w2, b.id);
  const ev = w2.events.find((e) => e.type === 'leave');
  assert.ok(ev);
  assert.equal(ev.x, undefined, '不送位置');
});

function endStation(boss) {
  for (let seed = 1; seed <= 400; seed++) {
    const run = { ...newRun(seed), seg: 3, col: 9, node: 0, path: Array(10).fill(0), station: 29, mist: 0 };
    const w = createWorld(stationSeed(run), null, { map: TRAIN_MAP, players: 2, run });
    if (w.zm.train.fight?.boss === boss) return w;
  }
  return null;
}
// 一直打到 Boss 出來（其他的殭屍打掉）
function untilBoss(w) {
  const [a] = w.players;
  for (let i = 0; i < SIM_HZ * 1200; i++) {
    stepWorldMulti(w, idle(w));
    for (const p of w.players) p.hp = p.maxHp = 1e6;
    const boss = w.entities.find((e) => e.zboss === 'big' && !e.dead);
    if (boss) return boss;
    for (const e of w.entities) if (e.horde && !e.dead && !e.zboss && w.time - (e.bornT ??= w.time) > 3) dealDamage(w, e, 1e6, a, { name: '測試', rarity: 'common' }, { bleed: 0 });
  }
  return null;
}

test('終點站的焚化爐屍不怕火（之前火焰塔、燃燒彈、油桶照樣燒）', () => {
  const w = endStation('burner');
  assert.ok(w, '找得到焚化爐屍的終點站');
  const boss = untilBoss(w);
  assert.ok(boss);
  assert.equal(boss.fireImmune, true);
  assert.ok(ELITE.endTypes.includes('burner'));
});

test('縫合怪死在車外：碎塊從車外拆窗戶（之前卡在外面不動，最後一波打不完）', () => {
  const w = endStation('stitch');
  assert.ok(w, '找得到縫合怪的終點站');
  const boss = untilBoss(w);
  assert.ok(boss);
  assert.equal(inTrain(boss, w), false, '在車外');
  // 在這一步裡面打死（照樣算 Boss 死了、裂開）
  boss.burn = { t: 3, tick: 0.99, item: 'throw_molotov', src: { id: w.players[0].id, kind: 'player', name: 'A', x: boss.x, y: boss.y }, dps: 1e7 };
  for (let i = 0; i < 3 && !w.zm.bossParts?.length; i++) stepWorldMulti(w, idle(w));
  const parts = (w.zm.bossParts ?? []).map((id) => w.byId.get(id)).filter(Boolean);
  assert.equal(parts.length, 3, '裂成 3 塊');
  for (const e of parts) {
    assert.equal(e.zstate, 'out');
    assert.ok(e.win >= 0 && w.zm.windows[e.win], '有要拆的窗戶');
    assert.equal(e.noDoors, false);
  }
  // 會往窗戶走
  const d0 = parts.map((e) => Math.hypot(e.x - w.zm.windows[e.win].ax, e.y - w.zm.windows[e.win].ay));
  for (let i = 0; i < SIM_HZ * 3; i++) stepWorldMulti(w, idle(w));
  const moved = parts.filter((e, i) => e.dead || Math.hypot(e.x - w.zm.windows[e.win].ax, e.y - w.zm.windows[e.win].ay) < d0[i] - 0.5 || e.zstate !== 'out');
  assert.ok(moved.length >= 2, '往窗戶走了');
});

test('加入的人：換段之後霧拿掉了（之前一直在霧裡）；霧濃度 7 級的說明照火車模式', () => {
  const run = newRun(3);
  const c = new NetClient({ host: 'x', port: 1, code: '1', name: 'A' });
  c.handle({ t: 'w', id: 3, seed: stationSeed(run), mapId: TRAIN_MAP, coop: true, run: publicRun(run), tick: 0, time: 0 });
  const T = c.world.zm.train;
  T.misty = true;
  T.station = { ...T.station, misty: true };
  const tn = Array(36).fill(null);
  Object.assign(tn, { 0: 0, 1: 0, 2: 10, 3: 0, 4: 5, 5: -1, 6: 0, 7: [], 8: -1, 22: [2, 0, 0, [0]] });
  c.handle({ t: 's', sn: 1, k: 1, tm: 0, zm: { tn } });
  assert.equal(T.run.seg, 2);
  assert.equal(T.misty, false);
  assert.equal(T.station.misty, false);
  assert.ok(!FOG.text[6].includes('血'));
});
