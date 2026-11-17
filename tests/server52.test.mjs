import test from 'node:test';
import assert from 'node:assert/strict';
import { GameServer, ROOM_IDS } from '../src/net/server.js';
import { dealDamage } from '../src/sim/combat.js';
import { sameTeam } from '../src/sim/entity.js';
import { WEAPONS } from '../src/data/items.js';
import { timeLeft, raidTime } from '../src/sim/raid.js';
import { JOIN_MIN_LEFT } from '../src/net/protocol.js';
import { GAME_VERSION, SIM_HZ } from '../src/config.js';
import { cleanRooms, cleanLobby } from '../src/net/client.js';

// 0.52：伺服器一次開三張地圖（剩餘時間錯開）和殭屍模式；一般地圖選單人或組隊（隊長按開始，同一隊的是隊友），
// 裡面沒人的時候可以重置時間；殭屍模式第一個進來的是房長

const CODE = '654321';
function server() {
  const srv = new GameServer({ seed: 11, code: CODE });
  const open = (first) => {
    const c = { inbox: [], closed: false };
    c.link = srv.connect((t) => c.inbox.push(JSON.parse(t)), () => (c.closed = true));
    c.say = (m) => srv.message(c.link, JSON.stringify(m));
    c.last = (t) => [...c.inbox].reverse().find((m) => m.t === t);
    if (first) c.say(first);
    return c;
  };
  const join = (name, room, extra = {}) => open({ t: 'hello', v: GAME_VERSION, code: CODE, name, room, ...extra });
  const tick = (n = 1) => {
    for (let i = 0; i < n; i++) srv.tick();
  };
  return { srv, open, join, tick };
}

test('伺服器：三張地圖、殭屍模式、搶劫模式、火車模式一起開；查詢看得到每一間，三張地圖的剩餘時間都不一樣', () => {
  const { srv, open } = server();
  assert.deepEqual([...srv.rooms.keys()], ROOM_IDS);
  const q = open({ t: 'info', v: GAME_VERSION, code: CODE });
  const i = q.last('i');
  assert.ok(q.closed, '查詢完就斷線');
  const rooms = cleanRooms(i.rooms);
  assert.deepEqual(rooms.map((r) => r.id), ['forest', 'mine', 'city', 'asylum', 'heist_jewelry', 'heist_bank', 'heist_mall', 'heist_tower', 'heist_truck', 'heist_police', 'train_station']);
  const lefts = rooms.filter((r) => ['forest', 'mine', 'city'].includes(r.id)).map((r) => Math.round(r.left));
  assert.equal(new Set(lefts).size, 3, `剩餘時間錯開：${lefts}`);
  assert.ok(lefts.every((l) => l >= JOIN_MIN_LEFT), '一開始每一張都進得去');
  assert.equal(rooms[3].phase, 'lobby', '殭屍模式在房間等');
  assert.ok(rooms.slice(4, 10).every((r) => r.phase === 'lobby' && r.max === 4 && r.hw === 0), '搶劫模式（0.64）也在房間等，最多 4 個人，警報還沒響');
  assert.ok(rooms[10].phase === 'lobby' && rooms[10].max === 5 && rooms[10].zr === 1, '火車模式（0.76）也在房間等，最多 5 個人（0.77：寫第幾站，還在第 1 站）');
  // 房號不對、版本不對
  const bad = open({ t: 'info', v: GAME_VERSION, code: '000000' });
  assert.equal(bad.last('x').text, '房號不對');
  assert.equal(bad.link.badCode, true, '猜錯房號會被記下來');
  const old = open({ t: 'info', v: '0.1.0', code: CODE });
  assert.match(old.last('x').text, /版本不同/);
  // 不說要做什麼：5 秒就斷
  const idle = open(null);
  for (let k = 0; k < SIM_HZ * 6 && !idle.closed; k++) srv.tick();
  assert.ok(idle.closed);
});

test('單人：直接進那一張地圖（其他人都是敵人）；沒有人的地圖只跑時間、敵人不動', () => {
  const { srv, join, tick } = server();
  const mine = srv.rooms.get('mine');
  const npc = mine.world.entities.find((e) => e.kind === 'npc' && !e.dead);
  const at = { x: npc.x, y: npc.y };
  const t0 = mine.world.time;
  tick(SIM_HZ * 3);
  assert.ok(mine.world.time > t0 + 2.9, '時間照跑');
  assert.deepEqual({ x: npc.x, y: npc.y }, at, '沒人的時候敵人不動');
  const a = join('小明', 'mine');
  assert.equal(a.link.sess.stage, 'play');
  assert.equal(a.last('w').mapId, 'mine');
  assert.equal(a.last('w').sq, 0);
  assert.equal(a.link.sess.player.team, null);
  const b = join('小華', 'mine');
  assert.equal(sameTeam(mine.world, a.link.sess.player, b.link.sess.player), false, '兩個單人是敵人');
  tick(SIM_HZ);
  assert.notDeepEqual({ x: npc.x, y: npc.y, s: npc.state }, { ...at, s: 'never' });
});

test('組隊：先進組隊房間；第一個是隊長，大家都準備好了隊長按開始，一起進去、同一隊；打到隊友減半，打到別人照常', () => {
  const { srv, join, tick } = server();
  const forest = srv.rooms.get('forest');
  const a = join('隊長', 'forest', { squad: true });
  const b = join('隊員', 'forest', { squad: true });
  tick();
  assert.equal(a.link.sess.stage, 'lobby');
  assert.equal(b.link.sess.stage, 'lobby');
  const la = cleanLobby(a.last('lobby'));
  assert.equal(la.squad, true);
  assert.equal(la.lead, true);
  assert.equal(la.isHost, true, '第一個進來的是隊長');
  assert.equal(la.canStart, false, '隊員還沒準備好');
  assert.ok(la.left > 0);
  assert.equal(cleanLobby(b.last('lobby')).isHost, false);
  b.say({ t: 'start' });
  assert.equal(b.link.sess.stage, 'lobby', '隊員按開始沒用');
  b.say({ t: 'ready', on: true });
  tick();
  assert.equal(cleanLobby(a.last('lobby')).canStart, true);
  a.say({ t: 'start' });
  assert.equal(a.link.sess.stage, 'play');
  assert.equal(b.link.sess.stage, 'play');
  const pa = a.link.sess.player;
  const pb = b.link.sess.player;
  assert.ok(pa.team !== null && pa.team === pb.team, '同一隊');
  assert.equal(a.last('w').sq, 1);
  assert.ok(Math.hypot(pa.x - pb.x, pa.y - pb.y) < 6, '一起出生');
  // 單人進來的是敵人
  const c = join('路人', 'forest');
  const pc = c.link.sess.player;
  const gun = WEAPONS.rifle_ar;
  const hp0 = pb.hp;
  dealDamage(forest.world, pb, 20, pa, gun);
  assert.equal(hp0 - pb.hp, 10, '打到隊友減半');
  const hc = pc.hp;
  dealDamage(forest.world, pc, 20, pa, gun);
  assert.equal(hc - pc.hp, 20, '打到別人照常');
  // 隊友欄、小地圖的隊友：只有同一隊的（0.53：伺服器每兩步送一次畫面狀態）
  tick();
  tick();
  const snapA = [...a.inbox].reverse().find((m) => m.t === 's');
  assert.deepEqual(snapA.team.map((t) => t[0]).sort(), [pa.id, pb.id].sort(), '隊友欄只有隊友');
  assert.deepEqual(snapA.mates.map((m) => m[0]), [pb.id]);
  const snapC = [...c.inbox].reverse().find((m) => m.t === 's');
  assert.equal(snapC.team, undefined, '單人沒有隊友欄');
  // 倒地：有隊友在的會倒地，單人直接死
  dealDamage(forest.world, pb, 500, pc, gun);
  assert.ok(pb.downed && !pb.dead, '有隊友：倒地等人扶');
  dealDamage(forest.world, pc, 500, pa, gun);
  assert.ok(pc.dead, '單人：直接死');
});

test('組隊：這一局快結束了不能開始（等新的一局）；開新的一局的時候在組隊房間等的人不用離開', () => {
  const { srv, join, tick } = server();
  const city = srv.rooms.get('city');
  city.world.time = raidTime(city.world) - JOIN_MIN_LEFT + 5;
  const a = join('隊長', 'city', { squad: true });
  tick();
  assert.equal(cleanLobby(a.last('lobby')).late, true);
  a.say({ t: 'start' });
  assert.equal(a.link.sess.stage, 'lobby', '快結束了：不能開始');
  for (let k = 0; k < SIM_HZ * 70 && city.raidNo === 1; k++) {
    if (k % SIM_HZ === 0) a.say({ t: 'p' }); // 「我還在」（瀏覽器每秒送一次）
    tick();
  }
  assert.equal(city.raidNo, 2, '換新的一局');
  assert.equal(a.link.sess.stage, 'lobby', '還在組隊房間');
  assert.ok(!a.closed);
  tick(SIM_HZ * 2 + 1);
  assert.equal(cleanLobby(a.last('lobby')).late, false);
  a.say({ t: 'start' });
  assert.equal(a.link.sess.stage, 'play', '一個人也可以組隊開始');
});

test('重置時間：裡面有活著的人不行；沒人了才可以（開新的一局、25 分鐘）；殭屍模式不能重置', () => {
  const { srv, open, join, tick } = server();
  const mine = srv.rooms.get('mine');
  const reset = (room) => open({ t: 'reset', v: GAME_VERSION, code: CODE, room }).last('rs');
  const a = join('小明', 'mine');
  tick();
  const no = reset('mine');
  assert.equal(no.ok, false);
  assert.match(no.text, /還有 1 個人/);
  a.say({ t: 'bye' });
  tick();
  const before = timeLeft(mine.world);
  const ok = reset('mine');
  assert.equal(ok.ok, true);
  assert.equal(mine.raidNo, 2);
  assert.ok(timeLeft(mine.world) > before, '時間重新算');
  assert.equal(Math.round(timeLeft(mine.world)), raidTime(mine.world));
  assert.equal(reset('asylum').ok, false);
  assert.equal(reset('nope').ok, false);
  const bad = open({ t: 'reset', v: GAME_VERSION, code: '111111', room: 'mine' });
  assert.equal(bad.link.badCode, true);
  // 30 秒內不能再重置（開新的一局要花一點時間，一直按會讓整台伺服器卡住）
  const again = reset('mine');
  assert.equal(again.ok, false);
  assert.match(again.text, /剛重置過/);
  tick(SIM_HZ * 31);
  // 死了停在結算畫面的人不算「裡面有人」
  const b = join('小華', 'mine');
  tick();
  const pb = b.link.sess.player;
  dealDamage(mine.world, pb, 999, { id: -1, kind: 'npc', name: '測試', x: pb.x + 1, y: pb.y }, WEAPONS.rifle_ar);
  assert.equal(reset('mine').ok, true);
  assert.ok(b.last('end'), '死了的人收到這一局結束');
});

test('殭屍模式：第一個進來的是房長，大家都準備好了房長按開始；開始之後進來的直接加入', () => {
  const { srv, join, tick } = server();
  const zr = srv.rooms.get('asylum');
  const a = join('房長', 'asylum');
  const b = join('小明', 'asylum');
  tick();
  assert.equal(zr.phase, 'lobby');
  const la = cleanLobby(a.last('lobby'));
  assert.equal(la.isHost, true);
  assert.equal(la.lead, true);
  assert.equal(la.squad, false);
  assert.equal(la.auto, false, '不會自動開始');
  a.say({ t: 'start' });
  assert.equal(zr.phase, 'lobby', '小明還沒準備好');
  b.say({ t: 'ready', on: true });
  tick(SIM_HZ * 10);
  assert.equal(zr.phase, 'lobby', '房長沒按就不開始');
  a.say({ t: 'start' });
  assert.equal(zr.phase, 'raid');
  assert.equal(a.link.sess.stage, 'play');
  assert.equal(b.link.sess.stage, 'play');
  assert.equal(zr.world.coop, true);
  const c = join('晚到的', 'asylum');
  assert.equal(c.link.sess.stage, 'play', '開始之後直接加入');
  // 房長走了：下一個人變房長（回到房間的時候）
  const { srv: s2, join: j2, tick: t2 } = server();
  const x = j2('第一個', 'asylum');
  const y = j2('第二個', 'asylum');
  t2();
  x.say({ t: 'bye' });
  t2();
  assert.equal(cleanLobby(y.last('lobby')).isHost, true);
  void s2;
});

test('審查後：組隊倒地只剩敵人站著就不等了；組隊死了只看得到隊友；開始之後保險晚到不算違規', () => {
  const { srv, join, tick } = server();
  const forest = srv.rooms.get('forest');
  const a = join('隊長', 'forest', { squad: true });
  const b = join('隊員', 'forest', { squad: true });
  b.say({ t: 'ready', on: true });
  tick();
  a.say({ t: 'start' });
  const c = join('路人', 'forest');
  const [pa, pb, pc] = [a, b, c].map((x) => x.link.sess.player);
  b.say({ t: 'gear', loadout: { weapons: [null, null], inv: [] } });
  assert.equal(b.link.sess.strikes, 0, '保險晚到：不理、不算違規');
  // 隊員死了：只看得到隊長，看不到路人
  dealDamage(forest.world, pb, 500, pc, WEAPONS.rifle_ar);
  assert.ok(pb.downed);
  dealDamage(forest.world, pb, 500, pc, WEAPONS.rifle_ar);
  assert.ok(pb.dead);
  b.say({ t: 'watch', dir: 0 });
  assert.equal(b.link.sess.watch, pa.id, '看隊友');
  a.say({ t: 'bye' });
  tick();
  b.say({ t: 'watch', dir: 1 });
  assert.ok(b.link.sess.watch === null || b.link.sess.watch === undefined, '隊友都不在了：不能看敵人');
  // 新的一隊：一個倒地、另一個走了，只剩敵人站著：不等 30 秒
  const d = join('甲', 'forest', { squad: true });
  const e = join('乙', 'forest', { squad: true });
  e.say({ t: 'ready', on: true });
  tick();
  d.say({ t: 'start' });
  const pd = d.link.sess.player;
  dealDamage(forest.world, pd, 500, pc, WEAPONS.rifle_ar);
  assert.ok(pd.downed);
  e.say({ t: 'bye' });
  tick(3);
  assert.ok(pd.dead, '沒有隊友會來扶：直接死');
});

test('審查後：殭屍模式開始之後大家都走了（第 1 回合還沒開始）會回到房間；一間房間出錯只重開那一間', () => {
  const { srv, join, tick } = server();
  const zr = srv.rooms.get('asylum');
  const a = join('房長', 'asylum');
  tick();
  a.say({ t: 'start' });
  assert.equal(zr.phase, 'raid');
  a.say({ t: 'bye' });
  tick(2);
  assert.equal(srv.rooms.get('asylum').phase, 'lobby', '回到房間');
  const b = join('下一個', 'asylum');
  assert.equal(b.link.sess.stage, 'lobby', '下一個人是房長、在房間等');
  // 市區的遊戲邏輯出錯：只重開市區
  const city = srv.rooms.get('city');
  const forest = srv.rooms.get('forest');
  const c = join('小明', 'city');
  const err = console.error;
  console.error = () => {};
  city.tick = () => {
    throw new Error('boom');
  };
  tick();
  console.error = err;
  assert.notEqual(srv.rooms.get('city'), city, '市區重開了');
  assert.equal(srv.rooms.get('forest'), forest, '別的房間照常');
  assert.ok(c.last('end'), '市區裡的人收到結束（算撤離成功）');
  tick(2);
});
