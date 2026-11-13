import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput } from '../src/sim/world.js';
import { findPath } from '../src/sim/pathfind.js';
import { findInteractable } from '../src/sim/containers.js';
import { B } from '../src/sim/tiles.js';
import { STARTER, STEALTH, HEIST_LAYOUTS, HOLD_KINDS, BAGS, BAG_KINDS } from '../src/data/heist.js';
import { soundAlarm, heistTargets, securedCount } from '../src/sim/heist.js';
import { inDark, canSubdue } from '../src/sim/stealth.js';
import { encodeEntity } from '../src/net/host.js';
import { createMirror, applySnapshot } from '../src/net/client.js';
import { GameServer } from '../src/net/server.js';
import { cleanEvents } from '../src/net/events.js';
import { GAME_VERSION, SIM_DT } from '../src/config.js';

// 0.75 潛入：屍袋（裝屍體、背著走、垃圾子母車、逃亡車藏起來；地上的屍袋被看到會響）、從背後制伏保全（綁起來，不會有呼叫器；被看到會響）

const secs = (s) => Math.ceil(s / SIM_DT);
const run = (w, n = 1, inp = emptyInput()) => {
  const e0 = w.events.length;
  for (let i = 0; i < n; i++) stepWorld(w, inp);
  return w.events.slice(e0);
};
const hold = (w, n) => run(w, n, { ...emptyInput(), interactHeld: true });
const heist = (map = 'heist_bank', pick = {}, seed = 4242) => createWorld(seed, null, { map, heist: { ...STARTER, ...pick } });
const put = (p, x, y, fx = x, fy = y + 1) => {
  p.x = p.px = x;
  p.y = p.py = y;
  p.angle = Math.atan2(fy - y, fx - x);
};
const only = (w, keep = []) => {
  w.entities = w.entities.filter((e) => e.kind !== 'npc' || keep.includes(e));
  w.hs.looped = true;
};
const guards = (w) => w.entities.filter((e) => e.type === 'guard' && !e.dead);
const walkers = (w) => guards(w).filter((e) => e.route);
const free = (w, x, y) => !w.map.isSolid(Math.floor(x), Math.floor(y));
const post = (g, x, y, angle) => {
  put(g, x, y);
  Object.assign(g, { angle, post: angle, guard: true, lookSpan: 0.001, route: null, home: { x, y }, goal: null, path: null, state: 'idle', awareness: 0 });
};
const LOBBY = [30.5, 22.5];
const kill = (e) => Object.assign(e, { dead: true, hp: 0 });

test('每張地圖：暗處有兩台以上的垃圾子母車（走得到、不在巡邏的點、逃亡車的位置）', () => {
  for (const id of Object.keys(HEIST_LAYOUTS)) {
    const L = HEIST_LAYOUTS[id];
    const w = heist(id);
    const p = w.player;
    const from = [Math.floor(p.x), Math.floor(p.y)];
    const bins = [];
    for (let y = 0; y < w.map.h; y++) for (let x = 0; x < w.map.w; x++) if (w.map.getBlock(x, y) === B.DUMPSTER) bins.push([x, y]);
    assert.ok(bins.length >= 2, `${id}：${bins.length} 台`);
    for (const [x, y] of bins) {
      assert.ok(inDark(w.hs, x + 0.5, y + 0.5), `${id}：${x},${y} 在暗處`);
      const side = [[0, 1], [0, -1], [1, 0], [-1, 0]].map(([dx, dy]) => [x + dx, y + dy]).find(([nx, ny]) => free(w, nx + 0.5, ny + 0.5) && findPath(w.map, ...from, nx, ny, 40000));
      assert.ok(side, `${id}：${x},${y} 走得到`);
      for (const r of L.patrols ?? []) assert.ok(!r.some(([px, py]) => px === x && py === y), `${id}：不在巡邏的點`);
      for (const v of L.vans) assert.ok(!(x >= v.x && x < v.x + 3 && y >= v.y && y < v.y + 2), `${id}：不在逃亡車的位置`);
    }
  }
});

test('屍袋：戴面具按住 E 把屍體裝進去背著（很重、不能跑）；一個人 2 個；垃圾子母車、逃亡車藏起來（不算錢）；地上的屍袋被看到會響', () => {
  assert.ok(BAG_KINDS.includes('body') && BAGS.body.value === 0 && !BAGS.body.sprint);
  assert.ok(['hsbody', 'hsdump', 'hssubdue'].every((k) => HOLD_KINDS.includes(k)));
  const w = heist('heist_bank');
  const g = walkers(w)[0];
  only(w, [g]);
  const p = w.player;
  assert.equal(p.hsBodyBags, STEALTH.bodyBags);
  post(g, 24.5, 3.5, 0); // 後巷
  kill(g);
  put(p, g.x + 1, g.y, g.x, g.y);
  assert.equal(heistTargets(w, p).length, 0, '沒戴面具：碰不了');
  p.hsMasked = true;
  const t = findInteractable(w, p);
  assert.equal(t?.kind, 'hsbody');
  const ev = hold(w, secs(STEALTH.bag) + 2);
  assert.ok(g.bagged && ev.some((e) => e.type === 'hsBody' && e.id === p.id && e.n === STEALTH.bodyBags - 1), '裝進去了');
  const bag = w.hs.bags.find((b) => b.id === p.hsBag);
  assert.equal(bag?.kind, 'body', '背著屍袋');
  run(w, 2);
  assert.ok(p.hsSpeed < 0.8 && p.hsNoSprint, '很重、不能跑');
  assert.equal(heistTargets(w, p).some((q) => q.kind === 'hsbody'), false, '裝過了');
  // 垃圾子母車（後巷 24,2）
  put(p, 24.5, 3.4, 24.5, 2.5);
  assert.equal(w.map.getBlock(24, 2), B.DUMPSTER);
  assert.equal(findInteractable(w, p)?.kind, 'hsdump');
  const dev = hold(w, secs(STEALTH.dump) + 2);
  assert.ok(dev.some((e) => e.type === 'hsDump' && e.id === p.id) && p.hsBag === null && !w.hs.bags.some((b) => b.kind === 'body'), '藏好了');
  // 逃亡車：丟上車藏起來，不算錢
  const v = heist('heist_bank');
  only(v);
  const q = v.player;
  q.hsMasked = true;
  const z = v.hs.van.zone;
  put(q, (z.x0 + z.x1) / 2, (z.y0 + z.y1) / 2);
  const n0 = securedCount(v.hs);
  // 背著一袋屍袋站在車旁邊
  v.hs.bags.push({ id: ++v.hs.bagSeq, kind: 'body', x: q.x, y: q.y, carrier: q.id, by: q.id, fly: 0, vx: 0, vy: 0 });
  q.hsBag = v.hs.bagSeq;
  const vev = run(v, 2);
  assert.ok(vev.some((e) => e.type === 'hsDump') && q.hsBag === null, '逃亡車：藏好了');
  assert.equal(securedCount(v.hs), n0, '不算錢、不算袋數');
  // 地上的屍袋：亮的地方被保全看到就響
  const u = heist('heist_bank');
  const ug = walkers(u)[0];
  only(u, [ug]);
  post(ug, LOBBY[0] - 5, LOBBY[1], 0);
  u.hs.bags.push({ id: ++u.hs.bagSeq, kind: 'body', x: LOBBY[0], y: LOBBY[1], carrier: null, by: -1, fly: 0, vx: 0, vy: 0 });
  run(u, secs(1));
  assert.ok(u.hs.alarm && u.hs.why === 'body', '地上的屍袋被看到：響');
  // 屍袋用完了
  const x = heist('heist_bank');
  const xg = walkers(x)[0];
  only(x, [xg]);
  post(xg, 24.5, 3.5, 0);
  kill(xg);
  const xp = x.player;
  xp.hsMasked = true;
  xp.hsBodyBags = 0;
  put(xp, xg.x + 1, xg.y, xg.x, xg.y);
  const xt = findInteractable(x, xp);
  assert.ok(xt?.kind === 'hsbody' && xt.left === 0);
  hold(x, secs(STEALTH.bag) + 2);
  assert.ok(!xg.bagged && xp.hsBag === null, '屍袋用完了：裝不了');
});

test('屍體：裝進屍袋的不會被看到；暗處的屍體看不到（手電筒照到、貼身才看得到）；亮的地方照舊', () => {
  const setup = (bx, by, gx, gy, ang) => {
    const w = heist('heist_bank');
    const [a, b] = walkers(w);
    only(w, [a, b]);
    post(a, gx, gy, ang);
    put(b, bx, by);
    kill(b);
    return { w, a, b };
  };
  const lit = setup(LOBBY[0], LOBBY[1], LOBBY[0] - 5, LOBBY[1], 0);
  run(lit.w, secs(1));
  assert.ok(lit.w.hs.alarm && lit.w.hs.why === 'body', '亮的地方：響');
  const bagged = setup(LOBBY[0], LOBBY[1], LOBBY[0] - 5, LOBBY[1], 0);
  bagged.b.bagged = true;
  run(bagged.w, secs(2));
  assert.equal(bagged.w.hs.alarm, false, '裝進屍袋了：看不到屍體');
  const dark = setup(38.5, 3.5, 30.5, 3.5, 0); // 後巷 8 格（手電筒照不到）
  run(dark.w, secs(2));
  assert.equal(dark.w.hs.alarm, false, '暗處的屍體：看不到');
  const torch = setup(34.5, 3.5, 30.5, 3.5, 0); // 4 格：手電筒照到
  run(torch.w, secs(1));
  assert.ok(torch.w.hs.alarm, '手電筒照到：響');
});

test('制伏：從背後按住 E 綁起來（不會有呼叫器、不動、沒有手電筒）；從前面不行；按到一半放開他反擊；被別人看到響；看監視器的保全綁起來監視器就沒人看；警報響了一直綁著', () => {
  const setup = () => {
    const w = heist('heist_bank');
    const [a, b] = walkers(w);
    only(w, [a]);
    post(a, LOBBY[0], LOBBY[1], 0); // 朝東
    const p = w.player;
    p.hsMasked = true;
    put(p, LOBBY[0] - 1, LOBBY[1], LOBBY[0], LOBBY[1]); // 他背後
    p.crouching = true;
    return { w, a, b, p };
  };
  const s = setup();
  assert.ok(canSubdue(s.a, s.p));
  assert.equal(findInteractable(s.w, s.p)?.kind, 'hssubdue');
  const ev = hold(s.w, secs(STEALTH.subdue) + 2);
  assert.ok(s.a.tied && ev.some((e) => e.type === 'hsSubdue' && e.id === s.p.id), '綁起來了');
  assert.ok(!ev.some((e) => e.type === 'hsPager') && s.w.hs.pagers.length === 0, '沒有呼叫器');
  assert.equal(s.w.hs.alarm, false);
  const at = [s.a.x, s.a.y];
  s.p.crouching = false;
  put(s.p, LOBBY[0] + 3, LOBBY[1]); // 站在他面前也不會發現
  run(s.w, secs(3));
  assert.deepEqual([s.a.x, s.a.y], at, '綁著不動');
  assert.equal(s.w.hs.alarm, false, '綁起來的看不到人');
  // 別的保全看到被綁起來的保全：響
  s.w.entities.push(s.b);
  post(s.b, LOBBY[0] + 5, LOBBY[1], Math.PI);
  put(s.p, 2.5, 34.5);
  run(s.w, secs(1));
  assert.ok(s.w.hs.alarm && s.w.hs.why === 'tied', '看到被綁起來的保全：響');
  soundAlarm(s.w);
  assert.ok(s.a.tied && !s.a.police, '警報響了一直綁著');
  // 從前面不行
  const f = setup();
  put(f.p, LOBBY[0] + 1, LOBBY[1], LOBBY[0], LOBBY[1]);
  assert.equal(canSubdue(f.a, f.p), false);
  assert.ok(!heistTargets(f.w, f.p).some((t) => t.kind === 'hssubdue'), '從前面：不行');
  // 按到一半放開：他轉過來打你
  const r = setup();
  hold(r.w, secs(STEALTH.subdue * 0.5));
  assert.ok(r.a.grab && !r.a.tied, '抓著');
  const gx = r.a.x;
  hold(r.w, 3);
  assert.equal(r.a.x, gx, '抓著的時候不能動');
  run(r.w, secs(0.5));
  assert.ok(r.a.state === 'combat' && r.w.hs.alarm, '放開了：反擊（警報）');
  // 看監視器的保全：綁起來監視器就沒人看
  const o = heist('heist_bank');
  const op = guards(o).find((e) => e.op);
  only(o, [op]);
  op.tied = true;
  const oev = run(o, 2);
  assert.ok(o.hs.opDown && oev.some((e) => e.type === 'hsOpDown'));
});

test('連線：屍袋（地上的袋子、自己還有幾個）、裝進屍袋的屍體不畫、綁起來的保全；事件', () => {
  const w = heist('heist_bank');
  const [a, b] = walkers(w);
  kill(a);
  a.bagged = true;
  b.tied = true;
  assert.equal(encodeEntity(a).bb, 1);
  assert.equal(encodeEntity(b).td, 1);
  const CODE = '757575';
  const srv = new GameServer({ seed: 9, code: CODE });
  const inbox = [];
  const link = srv.connect((t) => inbox.push(JSON.parse(t)), () => {});
  const say = (m) => srv.message(link, JSON.stringify(m));
  const last = (t) => [...inbox].reverse().find((m) => m.t === t);
  say({ t: 'hello', v: GAME_VERSION, code: CODE, name: '搶匪', room: 'heist_bank' });
  srv.tick();
  say({ t: 'start' });
  const world = srv.rooms.get('heist_bank').world;
  const pa = link.sess.player;
  pa.hsBodyBags = 1;
  const g = world.entities.find((e) => e.route);
  g.tied = true;
  for (let i = 0; i < 4; i++) srv.tick();
  const snap = last('s');
  assert.equal(snap.me.hbb, 1);
  const mirror = createMirror(last('w').seed, last('w').id, last('w').mapId);
  applySnapshot(mirror, snap);
  assert.equal(mirror.player.hsBodyBags, 1);
  const mg = mirror.byId.get(g.id);
  if (mg) assert.ok(mg.tied, '綁起來的保全');
  const evs = cleanEvents([{ type: 'hsBody', id: 1, x: 3, y: 4, n: 1 }, { type: 'hsDump', id: 1, x: 3, y: 4 }, { type: 'hsSubdue', id: 1, x: 3, y: 4 }], 100, 100);
  assert.equal(evs.length, 3);
});

test('審查修正：制伏到一半準星轉到後門也不會放開（不會反擊）；砲塔不打綁起來的保全；請人出去的保全連線也知道；屍袋用完了屍體不搶門的 E', () => {
  // 銀樓：看監視器的保全在後門前面，蹲在他背後制伏，準星轉到後門
  const w = heist('heist_jewelry');
  const op = guards(w).find((e) => e.op);
  only(w, [op]);
  const p = w.player;
  p.hsMasked = true;
  p.crouching = true;
  put(p, 36.5, 6.5);
  const inp = (ax, ay) => ({ ...emptyInput(), interactHeld: true, aimX: ax, aimY: ay });
  for (let i = 0; i < secs(0.8); i++) stepWorld(w, inp(op.x, op.y));
  assert.ok(op.grab && p.hsHold?.kind === 'hssubdue');
  for (let i = 0; i < secs(1.2); i++) stepWorld(w, inp(36.5, 3)); // 準星轉到北邊的後門，還按著 E
  assert.ok(op.tied && !w.hs.alarm, '一直抓著同一個人：綁好了、沒有響');
  // 砲塔
  const s = heist('heist_bank');
  const [g] = walkers(s);
  only(s, [g]);
  post(g, LOBBY[0], LOBBY[1], 0);
  g.tied = true;
  soundAlarm(s);
  s.hs.deps.push({ id: 77, kind: 'sentry', owner: s.player.id, x: LOBBY[0] - 3, y: LOBBY[1], angle: 0, ammo: 60, max: 60, hp: 300, hpMax: 300, t: 0, cd: 0 });
  put(s.player, 2.5, 34.5);
  run(s, secs(3));
  assert.ok(!g.dead && g.hp === g.maxHp, '砲塔不打綁起來的保全');
  // 請人出去的保全：連線送 es（加入的那一邊不能從背後制伏）
  const e = walkers(heist('heist_bank'))[0];
  Object.assign(e, { state: 'escort', awareness: 1, escort: { id: 1, phase: 'go', t: 0, lost: 0 } });
  assert.equal(encodeEntity(e).es, 1);
  // 屍袋用完了：門比屍體優先
  const d = heist('heist_bank');
  const [c] = walkers(d);
  only(d, [c]);
  put(c, 36.5, 12.1);
  kill(c);
  const q = d.player;
  q.hsMasked = true;
  q.hsBodyBags = 0;
  put(q, 36.5, 12.8, 36.5, 11.5);
  assert.equal(findInteractable(d, q)?.kind, 'door');
});
