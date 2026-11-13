import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput, addPlayer } from '../src/sim/world.js';
import { findPath } from '../src/sim/pathfind.js';
import { openDoor } from '../src/sim/doors.js';
import { findInteractable } from '../src/sim/containers.js';
import { B } from '../src/sim/tiles.js';
import { angleDiff } from '../src/sim/visibility.js';
import { STARTER, STEALTH, HEIST_LAYOUTS, HOLD_KINDS } from '../src/data/heist.js';
import { soundAlarm, heistTargets } from '../src/sim/heist.js';
import { litAt, inDark, seeRate, trespasser, suspect, heistWallHit } from '../src/sim/stealth.js';
import { LINES } from '../src/data/voices.js';
import { GameServer } from '../src/net/server.js';
import { createMirror, applySnapshot } from '../src/net/client.js';
import { cleanEvents } from '../src/net/events.js';
import { GAME_VERSION, SIM_DT } from '../src/config.js';

// 0.74 潛入改版：暗處、手電筒、發現的速度、保全照路線巡邏、看監視器的保全、員工區的後門（撬鎖）、沒戴面具走進員工區被請出去

const secs = (s) => Math.ceil(s / SIM_DT);
const run = (w, n = 1, inp = emptyInput()) => {
  const e0 = w.events.length;
  for (let i = 0; i < n; i++) stepWorld(w, inp);
  return w.events.slice(e0);
};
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
// 站在這裡一直看著 angle（測試用：不巡邏、不左右看）
const post = (g, x, y, angle) => {
  put(g, x, y);
  Object.assign(g, { angle, post: angle, guard: true, lookSpan: 0.001, route: null, home: { x, y }, goal: null, path: null, state: 'idle', awareness: 0 });
};
// 跑到 cond 成立（最多 max 秒），回傳花了幾秒（沒成立是 Infinity）
const until = (w, cond, max) => {
  for (let i = 0; i < secs(max); i++) {
    if (cond()) return i * SIM_DT;
    run(w, 1);
  }
  return cond() ? max : Infinity;
};
const LOBBY = [30.5, 22.5];
const STAFF = [40.5, 12.5];

test('每張地圖：看監視器的保全（背對員工區的後門）、巡邏的路線走得通、後門（鎖著）在暗處、暗處在地圖裡', () => {
  for (const id of Object.keys(HEIST_LAYOUTS)) {
    const L = HEIST_LAYOUTS[id];
    const w = heist(id);
    const ops = guards(w).filter((e) => e.op);
    assert.equal(ops.length, 1, `${id}：一個看監視器的保全`);
    const op = ops[0];
    // 電腦在他面前
    let con = null;
    for (let y = 0; y < w.map.h && !con; y++) for (let x = 0; x < w.map.w && !con; x++) if (w.map.getBlock(x, y) === B.CONSOLE) con = [x + 0.5, y + 0.5];
    assert.ok(con && Math.hypot(con[0] - op.x, con[1] - op.y) < 1.6, `${id}：坐在電腦前面`);
    assert.ok(Math.abs(angleDiff(Math.atan2(con[1] - op.y, con[0] - op.x), op.post)) < 0.8, `${id}：面對電腦`);
    // 員工區的後門：一扇，外面是暗處、進去就是保全室（在他背後）
    const locks = [];
    for (let y = 0; y < w.map.h; y++) for (let x = 0; x < w.map.w; x++) if (w.map.getBlock(x, y) === B.LOCKED) locks.push([x, y]);
    assert.equal(locks.length, 1, `${id}：員工區的後門`);
    const [lx, ly] = locks[0];
    const sides = [[0, 1], [0, -1], [1, 0], [-1, 0]].map(([dx, dy]) => [lx + dx + 0.5, ly + dy + 0.5]).filter(([x, y]) => free(w, x, y));
    assert.equal(sides.length, 2, `${id}：門的兩邊都走得過去`);
    assert.ok(sides.some(([x, y]) => inDark(w.hs, x, y)), `${id}：外面是暗處`);
    const inside = sides.find(([x, y]) => Math.hypot(x - op.x, y - op.y) < 7);
    assert.ok(inside, `${id}：進去就是保全室`);
    assert.ok(Math.abs(angleDiff(Math.atan2(inside[1] - op.y, inside[0] - op.x), op.post)) > Math.PI / 2, `${id}：後門在他背後`);
    // 巡邏：每一個點都是空地、一個點走得到下一個點
    const ws = walkers(w);
    if (L.patrols) assert.equal(ws.length, L.guards, `${id}：${L.guards} 個巡邏的保全`);
    for (const g of ws) {
      for (let i = 0; i < g.route.length; i++) {
        const a = g.route[i];
        const b = g.route[(i + 1) % g.route.length];
        assert.ok(free(w, a.x, a.y), `${id}：${a.x},${a.y} 是空地`);
        assert.ok(findPath(w.map, Math.floor(a.x), Math.floor(a.y), Math.floor(b.x), Math.floor(b.y), 40000), `${id}：${a.x},${a.y} → ${b.x},${b.y} 走得到`);
      }
    }
    for (const d of w.hs.dark) assert.ok(d.x0 >= 0 && d.y0 >= 0 && d.x1 <= w.map.w && d.y1 <= w.map.h && d.x1 > d.x0 && d.y1 > d.y0, `${id}：暗處在地圖裡`);
  }
  // 每張有巡邏的地圖：至少一條路線走到暗處（落單的地方）
  for (const id of ['heist_jewelry', 'heist_bank', 'heist_mall', 'heist_tower', 'heist_police']) {
    const L = HEIST_LAYOUTS[id];
    const w = heist(id);
    assert.ok(L.patrols.some((r) => r.some(([x, y]) => inDark(w.hs, x + 0.5, y + 0.5))), `${id}：有路線經過暗處`);
  }
  // 巡邏的點不會在逃亡車可能停的地方（車停在那裡就走不到）
  for (const L of Object.values(HEIST_LAYOUTS)) {
    for (const r of L.patrols ?? []) for (const [x, y] of r) for (const v of L.vans) assert.ok(!(x >= v.x - 1 && x <= v.x + 3 && y >= v.y - 1 && y <= v.y + 2), `${L.name}：${x},${y} 在逃亡車旁邊`);
  }
  // 運鈔車：每台一個站著、一個繞著車走
  const t = heist('heist_truck', {}, 3);
  const trucks = t.hs.drills.filter((d) => d.kind === 'truck').length;
  assert.equal(walkers(t).length, trucks);
  assert.equal(guards(t).filter((e) => e.guard && !e.op).length, trucks);
});

test('發現的速度：亮的地方 5 格大約 2 秒、10 格大約 3.5 秒（以前 0.5、0.7 秒）；平民一樣', () => {
  assert.ok(Math.abs(1 / seeRate(5) - 2) < 0.1 && Math.abs(1 / seeRate(10) - 3.5) < 0.1 && 1 / seeRate(1) === 1);
  const when = (d) => {
    const w = heist('heist_bank');
    const g = walkers(w)[0];
    only(w, [g]);
    post(g, LOBBY[0] - d, LOBBY[1], 0);
    const p = w.player;
    p.hsMasked = true;
    put(p, ...LOBBY);
    return until(w, () => w.hs.alarm, 8);
  };
  const t5 = when(5);
  const t10 = when(10);
  assert.ok(t5 > 1.2 && t5 < 3.5, `5 格：${t5.toFixed(2)} 秒`);
  assert.ok(t10 > t5 + 0.4 && t10 < 6, `10 格：${t10.toFixed(2)} 秒`);
});

test('暗處：保全看不到（手電筒照到、貼身才看得到）；監視器也看不到；警報響了全亮', () => {
  const setup = () => {
    const w = heist('heist_bank');
    const g = walkers(w)[0];
    only(w, [g]);
    post(g, 30.5, 3.5, 0); // 後巷（暗處），朝東
    const p = w.player;
    p.hsMasked = true;
    return { w, g, p };
  };
  const a = setup();
  assert.ok(inDark(a.w.hs, 30.5, 3.5) && inDark(a.w.hs, 38.5, 3.5) && !inDark(a.w.hs, ...LOBBY));
  put(a.p, 38.5, 3.5); // 正前方 8 格：手電筒照不到
  assert.equal(litAt(a.w, a.p.x, a.p.y), false);
  run(a.w, secs(5));
  assert.ok(!a.w.hs.alarm && a.g.awareness < 0.35, '暗處 8 格：看不到');
  put(a.p, 34, 5.4); // 4 格、偏 28 度：在視野裡，手電筒照不到
  run(a.w, secs(5));
  assert.ok(!a.w.hs.alarm && a.g.awareness < 0.35, '手電筒旁邊的暗處：看不到');
  put(a.p, 34.5, 3.5); // 手電筒照到
  assert.equal(litAt(a.w, a.p.x, a.p.y), true);
  assert.ok(until(a.w, () => a.w.hs.alarm, 5) < 5, '手電筒照到：發現');
  // 貼身：暗處也看得到
  const b = setup();
  put(b.p, 31.6, 4.4); // 1.4 格、偏 40 度
  assert.equal(litAt(b.w, b.p.x, b.p.y), false);
  assert.ok(until(b.w, () => b.w.hs.alarm, 4) < 4, '貼身：發現');
  // 警報響了全亮
  soundAlarm(b.w);
  assert.equal(litAt(b.w, 50.5, 3.5), true);
});

test('巡邏：保全照路線走，每一個點停幾秒再走下一個；警報響了就不巡邏', () => {
  const w = heist('heist_jewelry');
  const g = walkers(w)[0];
  only(w, [g]);
  const p = w.player;
  const seen = new Set([g.routeI]);
  const start = g.routeI;
  let stops = 0;
  let still = 0;
  for (let i = 0; i < secs(60); i++) {
    const x = g.x;
    const y = g.y;
    run(w, 1);
    seen.add(g.routeI);
    if (Math.hypot(g.x - x, g.y - y) < 1e-6) still++;
    else {
      if (still > secs(1.5)) stops++;
      still = 0;
    }
  }
  assert.ok(seen.size >= Math.min(3, g.route.length), `走過好幾個點（${[...seen]}）`);
  assert.ok(stops >= 2, `每一個點停一下（${stops}）`);
  assert.ok(seen.has((start + 1) % g.route.length));
  assert.ok(!w.hs.alarm && p.hsSeen === 0, '沒戴面具：沒事');
  soundAlarm(w);
  assert.equal(g.route, null, '警報響了：不巡邏');
});

test('沒戴面具走進員工區：保全發現了走過來請你出去（不會響）；出去就沒事；第二次被看到就響；時間到了不出去也響；被抓之前出去就算了', () => {
  const setup = () => {
    const w = heist('heist_bank');
    const g = walkers(w)[0];
    only(w, [g]);
    post(g, STAFF[0] + 5, STAFF[1], Math.PI);
    g.guard = false; // 會走過來
    const p = w.player;
    put(p, ...STAFF);
    return { w, g, p };
  };
  const a = setup();
  assert.ok(trespasser(a.w, a.p) && !suspect(a.w, a.p));
  const ev = [];
  const got = (type) => ev.some((e) => e.type === type && e.id === a.p.id);
  for (let i = 0; i < secs(10) && !got('hsWarn'); i++) ev.push(...run(a.w, 1));
  assert.ok(got('hsEscort'), '發現了：走過來');
  assert.ok(got('hsWarn'), '抓到：請你出去');
  assert.ok(ev.some((e) => e.type === 'say' && e.line === 'getout'), '保全說「請你出去」');
  assert.ok(a.p.hsWarned === 1 && a.p.hsEscortT > 0 && !a.w.hs.alarm, '不會響');
  assert.ok(Math.hypot(a.g.x - a.p.x, a.g.y - a.p.y) <= STEALTH.escort.reach + 0.2, '走到你旁邊');
  put(a.p, ...LOBBY); // 出去了
  run(a.w, secs(1));
  assert.ok(a.p.hsEscortT === 0 && a.g.state !== 'escort' && !a.w.hs.alarm, '出去就沒事');
  // 第二次：可疑
  assert.ok(!suspect(a.w, a.p));
  put(a.p, ...STAFF);
  assert.ok(suspect(a.w, a.p) && !trespasser(a.w, a.p));
  post(a.g, STAFF[0] + 5, STAFF[1], Math.PI);
  assert.ok(until(a.w, () => a.w.hs.alarm, 6) < 6 && a.w.hs.why === 'guard', '第二次：警報響');
  // 時間到了還不出去
  const b = setup();
  for (let i = 0; i < secs(10) && !b.p.hsWarned; i++) run(b.w, 1);
  assert.ok(b.p.hsWarned && !b.w.hs.alarm);
  run(b.w, secs(STEALTH.escort.grace - 1));
  assert.equal(b.w.hs.alarm, false, '時間內不會響');
  assert.ok(until(b.w, () => b.w.hs.alarm, 3) < 3, '時間到了還在裡面：響');
  // 被抓到之前出去：算了
  const c = setup();
  const cev = [];
  for (let i = 0; i < secs(5) && !cev.some((e) => e.type === 'hsEscort'); i++) cev.push(...run(c.w, 1));
  assert.ok(cev.some((e) => e.type === 'hsEscort'));
  put(c.p, ...LOBBY);
  run(c.w, secs(2));
  assert.ok(!c.p.hsWarned && c.g.state !== 'escort' && !c.w.hs.alarm, '跑掉了：沒事、也不算被請出去過');
  // 戴了面具在員工區：照樣是可疑（看到就響）
  assert.ok(suspect(c.w, { ...c.p, x: STAFF[0], y: STAFF[1], hsMasked: true }));
});

test('監視器拍到沒戴面具的人在員工區：叫保全過來看（不會響）；看監視器的保全倒了：監視器沒人看、打壞也沒人發現；撬鎖', () => {
  const w = heist('heist_bank');
  const g = walkers(w)[0];
  only(w, [g]);
  w.hs.looped = false;
  post(g, ...LOBBY, 0);
  g.guard = false;
  const p = w.player;
  const cam = w.hs.cams.find((c) => Math.abs(c.base - Math.PI) < 0.1 && c.ty === 16); // 員工區東邊，朝西
  assert.ok(cam);
  put(p, cam.x - 4, cam.y);
  assert.ok(trespasser(w, p));
  const ev = [];
  for (let i = 0; i < secs(8) && !ev.some((e) => e.type === 'hsCamCall'); i++) ev.push(...run(w, 1));
  assert.ok(ev.some((e) => e.type === 'hsCamCall' && e.id === p.id && e.ok === 1), '監視器拍到：叫保全');
  assert.equal(w.hs.alarm, false, '不會響');
  assert.equal(g.state, 'investigate', '保全過來看');
  assert.ok(ev.some((e) => e.type === 'say' && e.line === 'radio'));
  // 看監視器的保全倒了：監視器沒人看
  const v = heist('heist_bank');
  const op = guards(v).find((e) => e.op);
  only(v, [op]);
  v.hs.looped = false;
  op.dead = true;
  const ev2 = run(v, 2);
  assert.ok(v.hs.opDown && ev2.some((e) => e.type === 'hsOpDown'), '監視器沒人看');
  const q = v.player;
  q.hsMasked = true;
  put(q, cam.x - 3, cam.y);
  run(v, secs(5));
  assert.equal(v.hs.alarm, false, '戴著面具被拍到：沒人看');
  for (const c of v.hs.cams.slice(0, STEALTH.broken + 1)) heistWallHit(v, c.tx, c.ty, -Math.cos(c.base), -Math.sin(c.base));
  assert.equal(v.hs.alarm, false, '打壞也沒人發現');
  // 撬鎖：戴面具按住 E，沒有聲音；沒戴面具只告訴你鎖著
  const u = heist('heist_bank');
  only(u);
  const me = u.player;
  put(me, 46.5, 5.3, 46.5, 6.5); // 保全室的後門外面（後巷）
  assert.equal(u.map.getBlock(46, 6), B.LOCKED);
  assert.equal(findInteractable(u, me)?.kind, 'locked', '沒戴面具：鎖著');
  me.hsMasked = true;
  assert.ok(heistTargets(u, me).some((t) => t.kind === 'hspick'));
  assert.equal(findInteractable(u, me)?.kind, 'hspick');
  assert.ok(HOLD_KINDS.includes('hspick'));
  const pev = run(u, secs(STEALTH.pick) + 2, { ...emptyInput(), interactHeld: true });
  assert.equal(u.map.getBlock(46, 6), B.DOOR_OPEN, '撬開了（門推開）');
  assert.ok(pev.some((e) => e.type === 'hsPick' && e.id === me.id));
  assert.ok(!pev.some((e) => e.type === 'noise' && e.noise.kind === 'door'), '沒有開門的聲音');
});

test('蹲著開門、關門很小聲（保全不理會）；看監視器的保全只看螢幕附近、聽到聲音轉頭但不離開位置', () => {
  const w = heist('heist_bank');
  only(w);
  const p = w.player;
  put(p, 36.5, 12.5, 36.5, 11.5);
  assert.equal(w.map.getBlock(36, 11), B.DOOR);
  p.crouching = true;
  openDoor(w, 36, 11, p);
  const n1 = w.noises[w.noises.length - 1];
  assert.ok(n1.crouch && n1.radius < 4, '蹲著：很小聲');
  w.map.setBlock(36, 11, B.DOOR);
  p.crouching = false;
  openDoor(w, 36, 11, p);
  const n2 = w.noises[w.noises.length - 1];
  assert.ok(!n2.crouch && n2.radius >= 10, '站著：照舊');
  // 看監視器的保全
  const v = heist('heist_bank');
  const op = guards(v).find((e) => e.op);
  only(v, [op]);
  const home = { x: op.x, y: op.y };
  let far = 0;
  for (let i = 0; i < secs(20); i++) {
    run(v, 1);
    far = Math.max(far, Math.abs(angleDiff(op.angle, op.post)));
  }
  assert.ok(far < 0.45, `只看螢幕附近（${far.toFixed(2)}）`);
  const q = v.player;
  q.hsMasked = true;
  put(q, op.x - 3, op.y - 1); // 背後的走路聲
  v.noises.push({ id: ++v.noiseSeq, x: q.x, y: q.y, radius: 8, kind: 'step', sourceId: q.id, time: v.time, zone: 0 });
  run(v, secs(1));
  assert.ok(Math.hypot(op.x - home.x, op.y - home.y) < 0.5, '不離開位置');
  assert.ok(Math.abs(angleDiff(op.angle, op.post)) > 0.5, '轉頭看');
});

test('連線：看監視器的保全倒了、被請出去過、還有幾秒；事件；台詞夠短', () => {
  const CODE = '747474';
  const srv = new GameServer({ seed: 9, code: CODE });
  const inbox = [];
  const link = srv.connect((t) => inbox.push(JSON.parse(t)), () => {});
  const say = (m) => srv.message(link, JSON.stringify(m));
  const last = (t) => [...inbox].reverse().find((m) => m.t === t);
  say({ t: 'hello', v: GAME_VERSION, code: CODE, name: '搶匪', room: 'heist_mall' });
  srv.tick();
  say({ t: 'start' });
  const world = srv.rooms.get('heist_mall').world;
  const pa = link.sess.player;
  const mirror = createMirror(last('w').seed, last('w').id, last('w').mapId);
  assert.equal(mirror.hs.dark.length, world.hs.dark.length, '暗處照種子自己算');
  world.hs.opDown = true;
  pa.x = pa.px = 40.5;
  pa.y = pa.py = 16.5; // 員工走廊
  pa.hsWarned = 1;
  pa.hsEscortT = 6;
  for (let i = 0; i < 4; i++) srv.tick();
  const snap = last('s');
  assert.equal(snap.hs.od, 1);
  assert.equal(snap.me.hw, 1);
  assert.ok(snap.me.he > 4 && snap.me.he < 6);
  applySnapshot(mirror, snap);
  assert.ok(mirror.hs.opDown && mirror.player.hsWarned === 1 && mirror.player.hsEscortT > 4);
  const evs = cleanEvents([{ type: 'hsEscort', id: 1, by: 2 }, { type: 'hsWarn', id: 1, by: 2, t: 10 }, { type: 'hsCamCall', id: 1, ok: 1 }, { type: 'hsOpDown' }, { type: 'hsPick', id: 1, x: 3, y: 4 }], 100, 100);
  assert.equal(evs.length, 5);
  for (const k of ['escort', 'getout', 'okay', 'radio']) assert.ok(LINES[k].every((t) => t.length <= 12), k);
});

test('審查修正：模板每一行一樣寬；請人出去的保全看到戴面具的隊友照平常慢慢發現；看監視器的保全不會一直叫人；監視器先看戴面具的；運鈔車繞車的保全不停在站著的保全那一格', () => {
  for (const [id, L] of Object.entries(HEIST_LAYOUTS)) {
    for (const r of L.building.rows) assert.equal(r.length, L.building.rows[0].length, `${id}：${r}`);
    for (const s of L.shops ?? []) for (const r of s.rows) assert.equal(r.length, s.rows[0].length, `${id} ${s.name}`);
  }
  // 請人出去的時候，隊友戴著面具站在 6 格外的亮處
  const w = heist('heist_bank');
  const g = walkers(w)[0];
  only(w, [g]);
  post(g, STAFF[0] + 5, STAFF[1], Math.PI);
  g.guard = false;
  const p = w.player;
  put(p, ...STAFF);
  for (let i = 0; i < secs(10) && !p.hsWarned; i++) run(w, 1);
  assert.ok(p.hsWarned && g.state === 'escort');
  const mate = addPlayer(w, { name: '隊友', heist: STARTER });
  mate.hsMasked = true;
  put(mate, g.x - 6, g.y);
  assert.ok(free(w, mate.x, mate.y) && suspect(w, mate));
  run(w, secs(0.8));
  assert.equal(w.hs.alarm, false, '不會一下子就響');
  // 看監視器的保全：看著沒戴面具的人，camCool 秒內只叫一次
  const v = heist('heist_bank');
  const op = guards(v).find((e) => e.op);
  only(v, [op, ...walkers(v)]);
  const q = v.player;
  put(q, op.x + Math.cos(op.post) * 1.4, op.y + Math.sin(op.post) * 1.4);
  const ev = run(v, secs(6));
  assert.equal(ev.filter((e) => e.type === 'hsCamCall').length, 1, '只叫一次');
  assert.ok(!v.hs.alarm && q.hsSeen < 0.5, '不算被發現');
  // 監視器：客人比較近、戴面具的比較遠：還是看戴面具的（響）
  const u = heist('heist_bank');
  only(u);
  u.hs.looped = false;
  const cam = u.hs.cams.find((c) => Math.abs(c.base - Math.PI) < 0.1 && c.ty === 16);
  u.hs.cams = [cam]; // 只看這一台（大廳那台隔著櫃台也拍得到員工區）
  put(u.player, cam.x - 4, cam.y);
  const m = addPlayer(u, { name: '面具', heist: STARTER });
  m.hsMasked = true;
  put(m, cam.x - 8, cam.y);
  const uev = [];
  for (let i = 0; i < secs(10) && !u.hs.alarm; i++) uev.push(...run(u, 1));
  assert.ok(u.hs.alarm && u.hs.why === 'camera', '監視器先看戴面具的');
  assert.ok(!uev.some((e) => e.type === 'hsCamCall'));
  // 運鈔車
  for (const seed of [1, 2, 3, 4]) {
    const t = heist('heist_truck', {}, seed);
    const posts = guards(t).filter((e) => e.guard && !e.op);
    for (const k of walkers(t)) for (const pt of k.route) assert.ok(!posts.some((e) => Math.floor(e.x) === Math.floor(pt.x) && Math.floor(e.y) === Math.floor(pt.y)), '不停在站著的保全那一格');
  }
});
