import test from 'node:test';
import assert from 'node:assert/strict';
import { GameServer } from '../src/net/server.js';
import { createMirror, applySnapshot, cleanRooms } from '../src/net/client.js';
import { dealDamage, finishDowned } from '../src/sim/combat.js';
import { makeItem } from '../src/sim/inventory.js';
import { lampFx } from '../src/sim/light.js';
import { createWorld, spawnNear } from '../src/sim/world.js';
import { GameMap } from '../src/sim/map.js';
import { B } from '../src/sim/tiles.js';
import { WEAPONS } from '../src/data/items.js';
import { lineClear } from '../src/sim/visibility.js';
import { OPAQUE } from '../src/sim/tiles.js';
import { zoneOf } from '../src/sim/zones.js';
import { raidTime } from '../src/sim/raid.js';
import { JOIN_MIN_LEFT } from '../src/net/protocol.js';
import { GAME_VERSION } from '../src/config.js';

// 0.63：下水道裡看得到隊友的燈照的地方；組隊死掉的人回到這一局（出生在隊友旁邊）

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

// A、B 組隊進市區
function squad() {
  const s = server();
  const a = s.join('隊長', 'city', { squad: true });
  const b = s.join('隊員', 'city', { squad: true });
  b.say({ t: 'ready', on: true });
  s.tick();
  a.say({ t: 'start' });
  const city = s.srv.rooms.get('city');
  return { ...s, a, b, city, pa: a.link.sess.player, pb: b.link.sess.player };
}

const kill = (world, p) => {
  const npc = world.entities.find((e) => e.kind === 'npc');
  p.hp = 1;
  dealDamage(world, p, 500, npc, WEAPONS.pistol_old);
  if (p.downed) finishDowned(world, p); // 有隊友：先倒地，倒太久就死
};
const back = (s, key, name = '隊員') => s.join(name, 'city', { rejoin: key });

test('會發光的燈：頭燈、戰術燈有；夜視儀、什麼都沒有的沒有', () => {
  const w = createWorld(1, null, { map: 'city' });
  const p = w.player;
  p.weapons = [makeItem(w, 'pistol_old'), null];
  p.slot = 0;
  assert.equal(lampFx(p), null);
  p.helmet = makeItem(w, 'helmet_police');
  p.helmet.att = { nvg: 'att_nvg' };
  assert.equal(lampFx(p), null, '夜視儀不會發光');
  p.helmet.att = { lamp: 'att_headlamp' };
  assert.ok(lampFx(p).view > 1 && lampFx(p).cone > 1, '頭燈');
  p.helmet = null;
  p.weapons[0].att = { light: 'att_light' };
  assert.ok(lampFx(p)?.view > 1, '槍的戰術燈');
});

test('隊友的燈：房主送隊友的面向和燈（沒有燈是 0），加入的人只收合理的數字；單人沒有', () => {
  const { pa, pb, a, city, join, tick } = squad();
  pb.helmet = makeItem(city.world, 'helmet_police');
  pb.helmet.att = { lamp: 'att_headlamp' };
  pb.angle = 1.25;
  tick(2);
  const m = [...a.inbox].reverse().find((x) => x.t === 's').mates.find((x) => x[0] === pb.id);
  assert.equal(m[4], 1.25);
  assert.ok(Array.isArray(m[5]) && m[5][0] > 1);
  const mirror = createMirror(1, pa.id, 'city');
  mirror.squad = true;
  applySnapshot(mirror, { t: 's', k: 1, mates: [m, [77, 5, 5, 0, 'x', [9, -3]], [78, 5, 5, 0, 0, 0], [79, 5, 5, 0, 0, ['1', 1]]] });
  const got = Object.fromEntries(mirror.mates.map((q) => [q.id, q]));
  assert.ok(Math.abs(got[pb.id].angle - 1.25) < 1e-9);
  assert.ok(got[pb.id].lamp.view > 1);
  assert.deepEqual([got[77].angle, got[77].lamp], [0, { view: 2, cone: 1 }], '倍率限制在 1～2');
  assert.equal(got[78].lamp, null);
  assert.equal(got[79].lamp, null);
  // 單人進來的人：沒有隊友的資料
  const c = join('路人', 'city');
  tick(2);
  assert.equal([...c.inbox].reverse().find((x) => x.t === 's').mates, undefined);
});

test('組隊死掉的人帶著回隊證回到這一局：和隊友同一隊、出生在隊友旁邊（看得到隊友），拿到新的回隊證', () => {
  const s = squad();
  const { a, b, pa, pb, city } = s;
  const keyA = a.last('w').rj;
  const keyB = b.last('w').rj;
  assert.match(keyB, /^[0-9a-f]{32}$/);
  assert.notEqual(keyA, keyB, '每個人不一樣');
  assert.equal(a.last('w').raid, city.raidNo);
  assert.ok(!JSON.stringify(a.inbox).includes(keyB), 'A 收不到 B 的回隊證');
  kill(city.world, pb);
  assert.ok(pb.dead);
  b.say({ t: 'bye' });
  // 隊長走到別的地方（不在一開始出生的地方）
  const far = city.world.mapDef.spawns.map((q) => ({ x: q.x + 0.5, y: q.y + 0.5 })).sort((u, v) => Math.hypot(v.x - pa.x, v.y - pa.y) - Math.hypot(u.x - pa.x, u.y - pa.y))[0];
  pa.x = pa.px = far.x;
  pa.y = pa.py = far.y;
  const b2 = back(s, keyB);
  const pb2 = b2.link.sess.player;
  assert.ok(pb2 && !pb2.dead && pb2 !== pb, '回來了');
  assert.equal(pb2.team, pa.team, '同一隊');
  const d = Math.hypot(pb2.x - pa.x, pb2.y - pa.y);
  assert.ok(d > 0.5 && d <= 4.5, `在隊友旁邊：${d}`);
  assert.ok(lineClear(city.world.map, OPAQUE, pa.x, pa.y, pb2.x, pb2.y) && zoneOf(city.world, pb2.x, pb2.y) === zoneOf(city.world, pa.x, pa.y), '不會隔著牆');
  const w2 = b2.last('w');
  assert.equal(w2.sq, 1);
  assert.match(w2.rj, /^[0-9a-f]{32}$/);
  assert.notEqual(w2.rj, keyB, '新的回隊證');
  // 舊的回隊證不能再用
  const again = back(s, keyB, '又來');
  assert.ok(again.closed);
  assert.match(again.last('x').text, /回不了隊伍/);
  // 再死一次：用新的回隊證回去
  kill(city.world, pb2);
  const b3 = back(s, w2.rj);
  assert.equal(b3.link.sess.player?.team, pa.team);
});

test('回不了隊伍：亂打的回隊證、還活著的人、隊友都死了或撤離了、快結束了、換了一局', () => {
  const s = squad();
  const { b, pa, pb, city } = s;
  const keyB = b.last('w').rj;
  const text = (c) => c.last('x')?.text ?? '';
  for (const bad of ['0'.repeat(32), 'nope', 123, { a: 1 }, keyB.toUpperCase()]) {
    const c = back(s, bad);
    assert.ok(c.closed, String(bad));
    assert.match(text(c), /回不了隊伍/);
  }
  assert.match(text(back(s, keyB)), /只有死掉的人/, 'B 還活著');
  // 隊友（A）也死了：回不去
  kill(city.world, pb);
  kill(city.world, pa);
  assert.match(text(back(s, keyB)), /隊友都不在了/);
  // 隊友撤離了：也回不去
  const v = squad();
  kill(v.city.world, v.pb);
  v.pa.result = { extracted: true, extract: '', time: v.city.world.time };
  assert.match(text(back(v, v.b.last('w').rj)), /隊友都不在了/);
  // A 復活不了；新的一隊試試快結束了、換局
  const t = squad();
  kill(t.city.world, t.pb);
  t.city.world.time = raidTime(t.city.world) - JOIN_MIN_LEFT + 5;
  assert.match(text(back(t, t.b.last('w').rj)), /只剩/);
  const u = squad();
  const keyU = u.b.last('w').rj;
  kill(u.city.world, u.pb);
  u.city.world.time = raidTime(u.city.world) + 10;
  u.tick(400);
  assert.ok(u.city.raidNo >= 2, '換了一局');
  assert.match(text(back(u, keyU)), /這一局已經結束了/);
});

test('單人進來的人沒有回隊證；房間清單送第幾局（加入的人只收整數）', () => {
  const { join, srv } = server();
  const c = join('路人', 'mine');
  assert.equal(c.last('w').rj, undefined);
  const rooms = cleanRooms(srv.rooms.get('mine') ? [srv.rooms.get('mine').roomInfo(), { id: 'city', raid: 'x' }] : []);
  assert.equal(rooms[0].raid, srv.rooms.get('mine').raidNo);
  assert.equal(rooms[1].raid, 0);
});

test('回到隊伍的出生點：在隊友旁邊、看得到隊友（隊友四周都是牆的話不會出生在牆外面）', () => {
  const map = new GameMap(20, 20);
  for (let y = 9; y <= 11; y++) for (let x = 9; x <= 11; x++) if (x !== 10 || y !== 10) map.setBlock(x, y, B.WALL);
  const w = createWorld(1, { map, spawn: { x: 2.5, y: 2.5 }, npcSpawns: [] });
  const mate = w.player; // 隊友站的位置不會被選到（有人站著）
  mate.x = mate.px = 10.5;
  mate.y = mate.py = 10.5;
  const at = spawnNear(w, mate);
  assert.deepEqual([at.x, at.y], [10.5, 10.5], '四周都是牆：站在隊友那一格（不會出生在牆外面）');
  // 隔著圍欄（擋路但看得到）：不會出生在圍欄另一邊
  const map2 = new GameMap(20, 20);
  for (let y = 0; y < 20; y++) map2.setBlock(6, y, B.FENCE);
  for (const [x, y] of [[4, 4], [4, 5], [4, 6], [5, 4], [5, 6], [3, 3], [3, 4], [3, 5], [3, 6], [3, 7], [4, 3], [5, 3], [4, 7], [5, 7], [6, 3], [6, 7]]) map2.setBlock(x, y, B.WALL);
  const w2 = createWorld(1, { map: map2, spawn: { x: 15.5, y: 15.5 }, npcSpawns: [] });
  const m2 = w2.player;
  m2.x = m2.px = 5.3;
  m2.y = m2.py = 5.7;
  const at3 = spawnNear(w2, m2);
  assert.ok(at3.x < 6, `圍欄這一邊：${at3.x},${at3.y}`);
  assert.deepEqual([at3.x % 1, at3.y % 1], [0.5, 0.5], '在格子中間（不會卡進牆）');
  // 開闊的地方：在旁邊一格
  mate.x = mate.px = 15.5;
  mate.y = mate.py = 15.5;
  const at2 = spawnNear(w, mate);
  const d = Math.hypot(at2.x - 15.5, at2.y - 15.5);
  assert.ok(d > 0.5 && d <= 1.5, `${d}`);
});

test('回到隊伍：只剩倒地的隊友也可以（出生在他旁邊）；殭屍模式、單人的房間不理回隊證', () => {
  const s = squad();
  const { b, pa, pb, city } = s;
  const keyB = b.last('w').rj;
  kill(city.world, pb);
  pa.downed = { t: 30, revive: 0 }; // A 倒在地上（還沒死）
  const b2 = back(s, keyB);
  const p2 = b2.link.sess.player;
  assert.equal(p2?.team, pa.team);
  assert.ok(Math.hypot(p2.x - pa.x, p2.y - pa.y) <= 4.5);
  // 殭屍模式：照常進房間（回隊證不算數）
  const z = s.join('殭屍', 'asylum', { rejoin: keyB });
  assert.ok(!z.closed && z.link.sess.stage === 'lobby');
});

test('畫面：隊友的燈照到、自己也看得到的地方才算看得到（轉角後面不算）；不在下水道、沒有燈、自己的燈不算；地圖改了才重算', async () => {
  const { Renderer } = await import('../src/render/renderer.js');
  const { computeVisibility } = await import('../src/sim/visibility.js');
  const w = createWorld(7331, null, { map: 'city' });
  const lamp = { view: 1.2, cone: 1.15 };
  // 鏡頭對著（px, py）（畫面外的燈不算）
  const mk = (px = 338.5, py = 56) => ({ world: w, alpha: 1, stats: { visMs: 0 }, ox: px * 16 - 640, oy: py * 16 - 360, onScreen: Renderer.prototype.onScreen });
  const lamps = (r, x, y) => Renderer.prototype.mateLamps.call(r, x, y);
  const lit = (L, x, y) => Renderer.prototype.litByMate.call({ lamps: L }, x, y);
  // 走道（338.5, 60.5）往北看：隊友在（338.5, 53.5）朝北照
  w.mates = [{ id: 99999, x: 338.5, y: 53.5, angle: -Math.PI / 2, down: false, lamp }];
  const L = lamps(mk(), 338.5, 60.5);
  assert.ok(L && L.list.length === 1);
  assert.equal(lit(L, 338.5, 45.5), true, '隊友前面、自己看得到');
  assert.equal(lit(L, 338.5, 57.5), false, '隊友背後（燈照不到）');
  assert.equal(lit(L, 348.5, 54.5), false, '牆後面（抽水站裡）');
  // 自己的視野：只有身邊；isVisible 算上隊友的燈，own 不算
  const view = { px: 338.5, py: 60.5, pa: Math.PI / 2, half: 0.5, range: 3, vis: computeVisibility(w.map, 338.5, 60.5, 3) };
  const fake = { world: w, view, lamps: L, litByMate: Renderer.prototype.litByMate };
  assert.equal(Renderer.prototype.isVisible.call(fake, 338.5, 45.5), true);
  assert.equal(Renderer.prototype.isVisible.call(fake, 338.5, 45.5, true), false);
  // 自己在抽水站裡（隔著牆）：隊友照的走道看不到
  const L2 = lamps(mk(), 348.5, 54.5);
  assert.equal(lit(L2, 338.5, 45.5), false);
  // 不在下水道、隊友沒有燈、自己（觀戰中看的人）的燈：都不算
  assert.equal(lamps(mk(60.5, 60.5), 60.5, 60.5), null, '街上');
  assert.equal(lamps(mk(200, 200), 338.5, 60.5), null, '燈在畫面外');
  w.mates = [{ id: 99999, x: 338.5, y: 53.5, angle: 0, down: false, lamp: null }];
  assert.equal(lamps(mk(), 338.5, 60.5), null, '沒有燈');
  w.player.x = w.player.px = 338.5; // 自己（觀戰時看的人）站在那裡
  w.player.y = w.player.py = 53.5;
  w.mates = [{ id: w.player.id, x: 338.5, y: 53.5, angle: -Math.PI / 2, down: false, lamp }];
  assert.equal(lamps(mk(), 338.5, 60.5), null, '自己');
  // 快取：同樣的位置不重算，地圖改了（開門、炸牆）才重算
  w.mates = [{ id: 99999, x: 338.5, y: 53.5, angle: -Math.PI / 2, down: false, lamp }];
  const r2 = mk();
  const a1 = lamps(r2, 338.5, 60.5);
  const a2 = lamps(r2, 338.5, 60.5);
  assert.equal(a1.list[0].vis, a2.list[0].vis);
  assert.equal(a1.far, a2.far);
  const rev = w.map.rev;
  w.map.setBlock(1, 1, w.map.getBlock(1, 1) === B.WALL ? B.NONE : B.WALL);
  assert.equal(w.map.rev, rev + 1);
  const a3 = lamps(r2, 338.5, 60.5);
  assert.notEqual(a3.list[0].vis, a1.list[0].vis);
  assert.notEqual(a3.far, a1.far);
});
