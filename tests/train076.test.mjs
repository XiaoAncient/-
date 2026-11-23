import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { B, boardsAt } from '../src/sim/tiles.js';
import { MAPS, MAP_IDS, TRAIN_MAP } from '../src/data/maps.js';
import { TM, TRAIN_WINDOWS, TRAIN_SPAWNS, ZOMBIE_SOURCES, CARS, TOP } from '../src/data/train.js';
import { trainWindowCells } from '../src/sim/mapgen_train.js';
import { trainCount, zombieRepair, zombiesLeft, updateZombieMode } from '../src/sim/zombies.js';
import { revive, dealDamage } from '../src/sim/combat.js';
import { GameServer } from '../src/net/server.js';
import { cleanRooms, cleanLobby, createMirror, applySnapshot } from '../src/net/client.js';
import { roomMode } from '../src/ui/menu.js';
import { GAME_VERSION, SIM_HZ } from '../src/config.js';

// 0.76 火車模式（第 1 批）：火車停在林場站，沿用殭屍模式的窗戶和拆木板；沒有分數、買的東西、掉落、回血；
// 一站三波；補木板用全隊的木板；扶起來只剩兩成生命；一定要 2 個人以上才能開始（伺服器的房間）

const train = (players = 2, seed = 7) => createWorld(seed, null, { map: TRAIN_MAP, players });
const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));

// 從 (sx, sy) 走得到哪些格子（四個方向；擋路的不能走）
function reach(map, sx, sy) {
  const seen = new Uint8Array(map.w * map.h);
  const q = [[sx, sy]];
  seen[sy * map.w + sx] = 1;
  while (q.length) {
    const [x, y] = q.pop();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx;
      const ny = y + dy;
      if (!map.inBounds(nx, ny) || seen[ny * map.w + nx] || map.isSolid(nx, ny)) continue;
      seen[ny * map.w + nx] = 1;
      q.push([nx, ny]);
    }
  }
  return seen;
}

test('火車模式的地圖：不在一般地圖的清單裡；窗戶 7 扇（14 格）都釘滿木板；外面、裡面都走得到；車廂是封起來的', () => {
  assert.equal(MAPS[TRAIN_MAP].train, true);
  assert.equal(MAPS[TRAIN_MAP].zombies, true);
  assert.ok(!MAP_IDS.includes(TRAIN_MAP), '出發畫面、輪流的地圖不會有它');
  assert.equal(roomMode(TRAIN_MAP), 'train');
  const w = train();
  const map = w.map;
  assert.equal(w.zm.windows.length, TRAIN_WINDOWS.length * 2);
  for (const z of w.zm.windows) assert.equal(boardsAt(map.getBlock(z.x, z.y)), 6);
  // 裡面：從出生點走得到每一扇窗的裡面那一格；走不到地圖邊上（封起來的）
  const s = TRAIN_SPAWNS[0];
  const inside = reach(map, s.x, s.y);
  for (const sp of TRAIN_SPAWNS) assert.ok(inside[sp.y * map.w + sp.x], `出生點 ${sp.x},${sp.y} 在車廂裡、走得到`);
  for (const z of w.zm.windows) {
    const ix = Math.floor(z.ix);
    const iy = Math.floor(z.iy);
    assert.ok(inside[iy * map.w + ix], `窗戶 ${z.x},${z.y} 的裡面走得到`);
  }
  for (let x = 0; x < map.w; x++) assert.ok(!inside[x] && !inside[(map.h - 1) * map.w + x], '車廂裡走不到地圖邊上');
  // 平車也走得到（生活車廂的門 → 走道 → 平車）
  assert.ok(inside[(TOP + 2) * map.w + CARS.flat.x0 + 3]);
  // 外面：殭屍從地圖邊上走得到每一扇窗的外面（北邊從月台、南邊從田裡）
  const fromNorth = reach(map, ZOMBIE_SOURCES.north[0].x, ZOMBIE_SOURCES.north[0].y);
  const fromSouth = reach(map, ZOMBIE_SOURCES.south[0].x, ZOMBIE_SOURCES.south[0].y);
  for (const z of w.zm.windows) {
    const ax = Math.floor(z.ax);
    const ay = Math.floor(z.ay);
    const seen = z.side === 'north' ? fromNorth : fromSouth;
    assert.ok(seen[ay * map.w + ax], `窗戶 ${z.x},${z.y} 的外面（${ax},${ay}）從${z.side === 'north' ? '月台' : '田裡'}走得到`);
  }
  for (const list of Object.values(ZOMBIE_SOURCES)) for (const c of list) assert.ok(!map.isSolid(c.x, c.y), `殭屍出來的地方 ${c.x},${c.y} 不能擋住`);
  // 一扇窗兩格，北、南的牆是橫的
  assert.deepEqual(trainWindowCells({ side: 'n', x: 3, y: 4 }), [{ x: 3, y: 4 }, { x: 4, y: 4 }]);
  assert.deepEqual(trainWindowCells({ side: 'w', x: 3, y: 4 }), [{ x: 3, y: 4 }, { x: 3, y: 5 }]);
});

test('火車模式的開局：沒有神秘箱、陷阱、堵住的門、分數；每個人帶老舊手槍 + 45 發、生鏽小刀、繃帶 2（1.9.0 沒有背包；1.12.0 沒有夾板）；會流血', () => {
  const w = train(2);
  assert.equal(w.zm.box, null);
  assert.deepEqual(w.zm.traps, []);
  assert.deepEqual(w.zm.doors, []);
  const T = w.zm.train;
  assert.deepEqual({ wave: T.wave, waves: T.waves, wood: T.wood, sources: T.sources, phase: T.phase }, { wave: 0, waves: 1, wood: TM.wood, sources: ZOMBIE_SOURCES, phase: 'fight' }); // 1.12.0 一開始的站一波
  assert.equal(T.station.name, '林場站', '0.77：新的一趟從林場站開始');
  assert.equal(w.zm.state, 'pre');
  assert.equal(w.zm.timer, TM.first);
  for (const p of w.players) {
    assert.equal(p.weapons[1].id, 'pistol_old');
    assert.equal(p.melee.id, 'melee_knife');
    assert.equal(p.backpack, null, '1.9.0 開局沒有背包');
    const n = (id) => p.inv.filter((it) => it.id === id).reduce((s, it) => s + it.n, 0);
    assert.equal(n('ammo_9mm'), 45);
    assert.equal(n('med_bandage'), 2);
    assert.equal(n('med_splint'), 0, '1.12.0 沒有夾板');
    assert.equal(n('throw_frag'), 0, '沒有手榴彈');
    assert.equal(p.pts, 0);
    assert.equal(p.canBleed, true, '火車模式有流血（繃帶用得到）');
    assert.ok(TRAIN_SPAWNS.some((s) => Math.hypot(s.x + 0.5 - p.x, s.y + 0.5 - p.y) < 0.01), '出生在生活車廂裡');
  }
  // 殭屍模式照舊
  const z = createWorld(7, null, { map: 'asylum', players: 1 });
  assert.equal(z.zm.train, null);
  assert.ok(z.zm.box);
  assert.equal(z.players[0].pts, 500);
});

test('火車模式的波數：每一波幾隻（2 個人 8、10、12，一共 30；多一個人多 25%）；殭屍從地圖邊上走過來，拆了窗戶爬進來', () => {
  assert.deepEqual([1, 2, 3].map((k) => trainCount(k, 2)), [8, 10, 12]);
  assert.equal([1, 2, 3].reduce((s, k) => s + trainCount(k, 2), 0), 30);
  assert.equal(trainCount(1, 1), 8, '單人測試照 2 個人算');
  assert.deepEqual([3, 4, 5].map((n) => [1, 2, 3].reduce((s, k) => s + trainCount(k, n), 0)), [38, 45, 53]);
  const w = train(2, 5);
  let spawned = null;
  let climbed = false;
  for (let i = 0; i < SIM_HZ * 70 && !climbed; i++) {
    stepWorldMulti(w, idle(w));
    for (const e of w.entities) {
      if (!e.horde || e.dead) continue;
      spawned ??= { x: e.x, y: e.y };
      if (e.zstate === 'in') climbed = true;
    }
    for (const p of w.players) p.hp = p.maxHp; // 不要讓人先死
  }
  assert.equal(w.zm.train.wave, 1);
  assert.ok(spawned, '第 1 波出來了');
  const edge = Math.min(spawned.x, spawned.y, w.map.w - spawned.x, w.map.h - spawned.y);
  assert.ok(edge < 3, `從地圖邊上出來（${spawned.x.toFixed(1)},${spawned.y.toFixed(1)}）`);
  assert.ok(climbed, '拆光木板爬進車廂了');
  assert.ok(w.zm.windows.some((z) => boardsAt(w.map.getBlock(z.x, z.y)) < 6), '有窗戶被拆了');
});

test('火車模式：撐過那一波就守住了這一站（1.12.0 第一站一波 30 隻；0.77：接著投票選下一站，不會結束）；全隊倒下就結束；沒有殭屍模式的掉落道具、分數', () => {
  const w = train(2, 9);
  const seen = [];
  let killed = 0;
  for (let i = 0; i < SIM_HZ * 400 && !w.zm.over && w.zm.train.phase === 'fight'; i++) {
    stepWorldMulti(w, idle(w));
    for (const e of w.entities) {
      if (e.horde && !e.dead && w.time - (e.bornT ??= w.time) > 2) {
        dealDamage(w, e, 1e6, w.players[0], { name: '測試', rarity: 'common' }, { bleed: 0 });
        killed++;
      }
    }
    const tag = `${w.zm.train.wave}:${w.zm.state}`;
    if (seen[seen.length - 1] !== tag) seen.push(tag);
  }
  assert.deepEqual(seen, ['0:pre', '1:active', '1:calm']);
  assert.equal(w.zm.over, null, '不會結束');
  assert.equal(w.zm.train.phase, 'route', '接著投票選下一站');
  for (const p of w.players) assert.equal(p.result, null);
  assert.equal(killed, 30, '一站 30 隻（2 個人）');
  assert.equal(w.players[0].pts, 0, '沒有分數');
  assert.ok(w.zm.drops.every((d) => d.kind[0] === 't'), '沒有殭屍模式的掉落道具（1.12.0 火車模式的零件、木板…照掉）');
  // 打死殭屍：算殺了幾隻，沒有分數（這一步的事件）
  const k = train(1, 4);
  const e0 = k.events.length;
  k.entities.push({ id: 999, horde: true, dead: true, type: 'zombie', x: 5, y: 5 });
  k.byId.set(999, k.entities[k.entities.length - 1]);
  k.events.push({ type: 'death', id: 999, by: k.players[0].id, x: 5, y: 5 });
  updateZombieMode(k, 0, e0);
  assert.equal(k.players[0].zkills, 1);
  assert.equal(k.players[0].pts, 0);
  // 全隊倒下：結束（第幾波寫在結果）
  const l = train(1, 3);
  l.zm.state = 'active';
  l.zm.train.wave = 2;
  l.players[0].dead = true;
  stepWorldMulti(l, idle(l));
  assert.equal(l.zm.over.won, false);
  assert.equal(l.players[0].result.title, '全隊倒在林場站（第 1 站、第 2 波）');
});

test('火車模式的窗戶：按住 E 釘一片用一塊木板（全隊共用），沒有分數；木板用完了修不了（提示，兩秒一次）', () => {
  const w = train(1);
  const p = w.players[0];
  const z = w.zm.windows.find((q) => q.side === 'north' && q.y === TOP);
  w.map.setBlock(z.x, z.y, B.BOARDS_0 + 3);
  Object.assign(p, { x: z.x + 0.5, y: z.y + 1.5, angle: -Math.PI / 2 });
  w.zm.train.wood = 2;
  for (let i = 0; i < SIM_HZ * 3; i++) {
    zombieRepair(w, p, true, 1 / SIM_HZ);
    w.time += 1 / SIM_HZ;
  }
  assert.equal(boardsAt(w.map.getBlock(z.x, z.y)), 5, '兩塊木板釘了兩片');
  assert.equal(w.zm.train.wood, 0);
  assert.equal(p.pts, 0, '沒有分數');
  const notes = w.events.filter((e) => e.type === 'notice' && e.text.includes('木板用完了'));
  assert.ok(notes.length >= 1 && notes.length <= 2, `提示不會一直跳（${notes.length}）`);
});

test('火車模式：扶起來只剩兩成生命；不會自己回血', () => {
  const w = train(2);
  w.coop = true;
  const [a, b] = w.players;
  b.downed = { t: 30, src: null, def: null, revive: 0 };
  b.hp = 0;
  revive(w, b, a);
  assert.equal(b.hp, Math.round(b.maxHp * TM.reviveHp));
  a.hp = 50;
  a.lastHitTime = -100;
  for (let i = 0; i < SIM_HZ * 10; i++) stepWorldMulti(w, idle(w));
  assert.equal(a.hp, 50, '不會回血');
  // 殭屍模式照舊（30 生命）
  const z = createWorld(3, null, { map: 'asylum', players: 2 });
  z.coop = true;
  z.players[1].downed = { t: 30, src: null, def: null, revive: 0 };
  revive(z, z.players[1], z.players[0]);
  assert.equal(z.players[1].hp, 30);
});

const CODE = '765432';
function server() {
  const srv = new GameServer({ seed: 21, code: CODE });
  const open = (first) => {
    const c = { inbox: [], closed: false };
    c.link = srv.connect((t) => c.inbox.push(JSON.parse(t)), () => (c.closed = true));
    c.say = (m) => srv.message(c.link, JSON.stringify(m));
    c.last = (t) => [...c.inbox].reverse().find((m) => m.t === t);
    if (first) c.say(first);
    return c;
  };
  const join = (name) => open({ t: 'hello', v: GAME_VERSION, code: CODE, name, room: TRAIN_MAP });
  const tick = (n = 1) => {
    for (let i = 0; i < n; i++) srv.tick();
  };
  return { srv, open, join, tick };
}

test('火車模式的房間：伺服器有一間；最多 5 個人；只有 1 個人不能開始（大廳寫要 2 個人）；2 個人準備好了房長按開始', () => {
  const { srv, open, join, tick } = server();
  const room = srv.rooms.get(TRAIN_MAP);
  assert.ok(room);
  const q = open({ t: 'info', v: GAME_VERSION, code: CODE });
  const info = cleanRooms(q.last('i').rooms).find((r) => r.id === TRAIN_MAP);
  assert.equal(info.max, 5);
  assert.equal(info.phase, 'lobby');
  const a = join('房長');
  tick();
  let la = cleanLobby(a.last('lobby'));
  assert.equal(la.isHost, true);
  assert.equal(la.need, 2);
  assert.equal(la.canStart, false, '只有 1 個人');
  a.say({ t: 'start' });
  assert.equal(room.phase, 'lobby', '1 個人按開始也不會開始');
  const b = join('小明');
  tick();
  la = cleanLobby(a.last('lobby'));
  assert.equal(la.canStart, false, '小明還沒準備好');
  b.say({ t: 'ready', on: true });
  tick(SIM_HZ * 3);
  la = cleanLobby(a.last('lobby'));
  assert.equal(la.canStart, true);
  a.say({ t: 'start' });
  assert.equal(room.phase, 'raid');
  assert.equal(room.world.coop, true);
  assert.equal(room.world.players.length, 2);
  // 6 個人：第 6 個進不來
  const more = ['c', 'd', 'e'].map((n) => join(n));
  tick();
  assert.equal(more.filter((c) => c.link.sess?.stage === 'play').length, 3);
  const six = join('第六個');
  assert.match(six.last('x').text, /最多 5 人/);
  // 殭屍模式照舊：1 個人也可以開始
  const s2 = server();
  const z = s2.srv.rooms.get('asylum');
  const zc = s2.open({ t: 'hello', v: GAME_VERSION, code: CODE, name: '殭屍', room: 'asylum' });
  s2.tick();
  zc.say({ t: 'start' });
  assert.equal(z.phase, 'raid', '殭屍模式 1 個人就能開始');
});

test('火車模式的連線：房主送第幾波、一共幾波、木板；加入的人照著顯示（亂送的不收）', () => {
  const { srv, join, tick } = server();
  const room = srv.rooms.get(TRAIN_MAP);
  const a = join('A');
  const b = join('B');
  tick();
  b.say({ t: 'ready', on: true });
  tick();
  a.say({ t: 'start' });
  room.world.zm.train.wave = 1;
  room.world.zm.train.wood = 5;
  room.world.zm.state = 'active';
  const sess = a.link.sess;
  const snap = room.snapshot(sess, [], []);
  assert.deepEqual(snap.zm.tn.slice(0, 3), [1, 1, 5]); // 1.12.0 第一站一波
  assert.equal(snap.zm.b[0], 0, '沒有神秘箱也送得出去');
  const mirror = createMirror(room.seed, sess.id, TRAIN_MAP);
  applySnapshot(mirror, snap);
  assert.equal(mirror.zm.train.wave, 1);
  assert.equal(mirror.zm.train.wood, 5);
  assert.equal(mirror.zm.box, null);
  assert.deepEqual(mirror.zm.traps, []);
  assert.equal(zombiesLeft(mirror), mirror.zm.left);
  applySnapshot(mirror, { ...snap, zm: { ...snap.zm, tn: [99, 'x', -4] } });
  assert.ok(mirror.zm.train.wave <= mirror.zm.train.waves && mirror.zm.train.wood === 0, '亂送的數字夾在範圍裡');
});

test('審查後：火車模式的波數提示送得到加入的人（train 欄位）；死了斷線再回來還是死的，活著的人回來照原本的生命、子彈', async () => {
  const { cleanEvents } = await import('../src/net/events.js');
  const evs = cleanEvents([{ type: 'zround', round: 2, train: true }, { type: 'zroundEnd', round: 2, train: true }, { type: 'zover', won: 1, round: 3, train: true }, { type: 'zround', round: 5 }]);
  assert.deepEqual(evs.map((e) => Boolean(e.train)), [true, true, true, false]);
  const { srv, join, tick } = server();
  const room = srv.rooms.get(TRAIN_MAP);
  const a = join('A');
  const b = join('B');
  tick();
  b.say({ t: 'ready', on: true });
  tick();
  a.say({ t: 'start' });
  const w = room.world;
  const pb = w.players.find((p) => p.name === 'B');
  const pa = w.players.find((p) => p.name === 'A');
  // A 活著、用掉一些子彈、受傷：離開又回來照舊（B 還活著，這一站沒有結束）
  pa.hp = 37;
  const ammo = pa.inv.find((it) => it.id === 'ammo_9mm');
  ammo.n = 12;
  pa.zkills = 4;
  a.say({ t: 'bye' });
  tick();
  join('A');
  tick();
  const pa2 = w.players.find((p) => p.name === 'A');
  assert.equal(pa2.dead, false);
  assert.equal(pa2.hp, 37);
  assert.equal(pa2.zkills, 4, '殺了幾隻接著算');
  assert.equal(pa2.inv.filter((it) => it.id === 'ammo_9mm').reduce((s, it) => s + it.n, 0), 12, '子彈不會補滿');
  // B 死了、離開、又回來：還是死的
  Object.assign(pb, { dead: true, hp: 0 });
  b.say({ t: 'bye' });
  tick();
  assert.ok(!w.players.some((p) => p.name === 'B'));
  const b2 = join('B');
  tick();
  const pb2 = w.players.find((p) => p.name === 'B');
  assert.equal(b2.link.sess.stage, 'play');
  assert.equal(pb2.dead, true, '死了回來還是死的');
  // 新的人（沒來過的名字）：照開局的裝備
  join('C');
  tick();
  assert.equal(w.players.find((p) => p.name === 'C').inv.filter((it) => it.id === 'ammo_9mm').reduce((s, it) => s + it.n, 0), 45);
});

test('0.76.1 火車模式：流血流不死，最少剩 10 生命（還在流血，要繃帶才止得住）；殭屍模式以外照舊流到死', async () => {
  const { bleedTick } = await import('../src/sim/combat.js');
  const w = train(1);
  const p = w.players[0];
  p.hp = 30;
  p.bleeding = true;
  for (let i = 0; i < SIM_HZ * 120; i++) bleedTick(w, p, 1 / SIM_HZ);
  assert.equal(p.hp, TM.bleedFloor);
  assert.equal(p.dead, false);
  assert.equal(p.bleeding, true, '還在流血');
  p.hp = 6; // 被咬到 10 以下：流血不會再扣
  bleedTick(w, p, 5);
  assert.equal(p.hp, 6);
  const f = createWorld(3, null, { players: 1 });
  const q = f.players[0];
  q.hp = 5;
  q.bleeding = true;
  for (let i = 0; i < SIM_HZ * 30 && !q.dead; i++) bleedTick(f, q, 1 / SIM_HZ);
  assert.equal(q.dead, true, '搜打撤照舊會流血流死');
});

test('1.12.0 火車模式不會骨折了（使用者：拿掉夾板），殭屍模式照舊不會', () => {
  const zombieBite = { name: '咬', rarity: 'common' };
  const count = (map) => {
    const w = createWorld(13, null, { map, players: 1 });
    const p = w.players[0];
    const z = { id: -50, kind: 'npc', name: '霧屍', type: 'zombie', x: p.x + 1, y: p.y };
    let n = 0;
    for (let i = 0; i < 200; i++) {
      p.hp = 1e6;
      p.fracture = null;
      dealDamage(w, p, 40, z, zombieBite, { melee: true, bleed: 0 });
      if (p.fracture) n++;
    }
    return n;
  };
  assert.equal(count(TRAIN_MAP), 0, '火車模式不會骨折');
  assert.equal(count('asylum'), 0, '殭屍模式不會骨折');
});
