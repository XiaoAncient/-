import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput } from '../src/sim/world.js';
import { inSewer } from '../src/sim/zones.js';
import { raidTime, timeLeftFor, deadlineOf, raidEndAt, extractDefs, extractStatus } from '../src/sim/raid.js';
import { GameHost } from '../src/net/host.js';
import { GameServer } from '../src/net/server.js';
import { dealDamage } from '../src/sim/combat.js';
import { WEAPONS } from '../src/data/items.js';
import { createMirror, applySnapshot, cleanRooms } from '../src/net/client.js';
import { NEXT_RAID_DELAY } from '../src/net/protocol.js';
import { powerOn } from '../src/sim/power.js';
import { EXTRACT_HOLD } from '../src/data/raid.js';
import { GAME_VERSION, SIM_HZ } from '../src/config.js';

// 0.62：每個人第一次進城市下水道，自己的時間重新計算（再一整局）；之後出去再進來不會再算

// 下水道裡的一格（抽水站電閘旁邊）
function sewerSpot(w) {
  const b = w.breaker;
  const [dx, dy] = [[0, 1], [0, -1], [1, 0], [-1, 0]].find(([x, y]) => !w.map.isSolid(b.x + x, b.y + y) && inSewer(w, b.x + x + 0.5, b.y + y + 0.5));
  return { x: b.x + dx + 0.5, y: b.y + dy + 0.5 };
}
const put = (p, at) => {
  p.x = p.px = at.x;
  p.y = p.py = at.y;
};
// 敵人都不動、自己打不死
function calm(w) {
  for (const e of w.entities) if (e.kind !== 'player') e.frozen = true;
  for (const p of w.players) p.hp = p.maxHp = 1e9;
}
const steps = (w, n = 1) => {
  for (let i = 0; i < n; i++) stepWorld(w, emptyInput());
};

test('第一次進下水道：自己的時間重新計算（再一整局），出去再進來不會再算', () => {
  const w = createWorld(7, null, { map: 'city' });
  calm(w);
  const p = w.player;
  const street = { x: p.x, y: p.y };
  steps(w);
  assert.equal(p.deadline, undefined, '在街上：照一局的時間');
  assert.equal(deadlineOf(w, p), raidTime(w));
  w.time = 600;
  w.events.length = 0;
  put(p, sewerSpot(w));
  steps(w);
  assert.ok(Math.abs(p.deadline - (600 + raidTime(w))) < 0.1, '從現在起再一整局');
  assert.ok(Math.abs(timeLeftFor(w, p) - raidTime(w)) < 0.1);
  // 爬出去、過一陣子再下來：不會再算
  const first = p.deadline;
  put(p, street);
  steps(w);
  w.time = 1200;
  w.events.length = 0;
  put(p, sewerSpot(w));
  steps(w, 3);
  assert.equal(p.deadline, first);
});

test('重新計時的人：原本的時間到了還活著（直升機飛走了），自己的時間到才失蹤', () => {
  const w = createWorld(7, null, { map: 'city' });
  calm(w);
  const p = w.player;
  const e5 = extractDefs(w).findIndex((e) => e.id === 'E5');
  w.time = 300;
  put(p, sewerSpot(w));
  steps(w);
  assert.ok(p.deadline > raidTime(w));
  w.time = raidTime(w) - 100;
  steps(w);
  assert.equal(w.raid.extracts[e5].open, true, '原本的最後 5 分鐘：直升機來了');
  w.time = raidTime(w) - 0.01;
  w.events.length = 0;
  steps(w, 3);
  assert.ok(!p.dead && !p.result, '原本的時間到了：還在');
  assert.equal(w.raid.extracts[e5].open, false, '直升機飛走了');
  assert.ok(w.events.some((e) => e.type === 'extractClose' && e.extract === 'E5'));
  assert.equal(extractStatus(w, e5).state, 'closed');
  assert.ok(Math.abs(timeLeftFor(w, p) - (p.deadline - w.time)) < 1e-9);
  w.time = p.deadline - 0.01;
  steps(w, 3);
  assert.ok(p.dead);
  assert.match(p.result.title, /失蹤/);
});

test('沒進過下水道的人照原本的時間；原本的時間到了才進下水道不算', () => {
  const w = createWorld(7, null, { map: 'city' });
  calm(w);
  const p = w.player;
  w.time = raidTime(w) - 0.01;
  steps(w, 3);
  assert.ok(p.dead, '時間到：失蹤');
  assert.equal(p.deadline, undefined);
  // 已經失蹤的人被搬進下水道：不會復活、不會重新計時
  put(p, sewerSpot(w));
  steps(w);
  assert.equal(p.deadline, undefined);
  // 原本的時間已經過了才下去（同一步）：不算，照樣失蹤
  const w2 = createWorld(7, null, { map: 'city' });
  calm(w2);
  w2.time = raidTime(w2) + 1;
  put(w2.player, sewerSpot(w2));
  steps(w2);
  assert.ok(w2.player.dead);
  assert.equal(w2.player.deadline, undefined);
});

// 開房：一個人下水道、一個人在街上
function room() {
  const host = new GameHost({ seed: 7, code: '123456', map: 'city' });
  const join = (name) => {
    const sess = host.connect(() => {}, () => {});
    sess.out = [];
    sess.send = (t) => sess.out.push(JSON.parse(t));
    host.hello(sess, { t: 'hello', v: GAME_VERSION, code: '123456', name });
    return sess;
  };
  const a = join('A');
  const b = join('B');
  calm(host.world);
  const tick = (n = 1) => {
    for (let i = 0; i < n; i++) {
      for (const s of host.sessions) s.silent = 0; // 「我還在」
      host.tick();
    }
  };
  return { host, a, b, join, tick };
}

test('開房：等重新計時的人撤離、死掉或時間到才換局（這段時間不能加入）；只有他自己的時間變了', () => {
  const { host, a, b, join, tick } = room();
  const w = host.world;
  const [pa, pb] = [a.player, b.player];
  w.time = 400;
  put(pa, sewerSpot(w));
  tick();
  assert.ok(pa.deadline > raidTime(w), 'A 重新計時');
  assert.equal(pb.deadline, undefined, 'B 照原本的時間');
  w.time = raidTime(w) - 0.01;
  tick(3);
  assert.ok(pb.dead && !pa.dead, '原本的時間到：B 失蹤、A 還在');
  assert.equal(raidEndAt(w), pa.deadline);
  tick(SIM_HZ * (NEXT_RAID_DELAY + 1));
  assert.equal(host.raidNo, 1, 'A 還在：不換局');
  const c = join('C');
  assert.notEqual(c.stage, 'play', '這段時間不能加入');
  // A 從排水口撤離（撤離的人會從這一局拿掉）：再幾秒才換局（讓他看到結果）
  powerOn(w, pa);
  const e7 = extractDefs(w).find((e) => e.id === 'E7');
  put(pa, e7);
  tick(SIM_HZ * (EXTRACT_HOLD + 0.5));
  assert.ok(pa.result?.extracted, 'A 撤離了');
  assert.ok(!w.players.includes(pa));
  assert.ok(raidEndAt(w) > raidTime(w));
  tick(SIM_HZ * (NEXT_RAID_DELAY - 1));
  assert.equal(host.raidNo, 1);
  tick(SIM_HZ * 2);
  assert.equal(host.raidNo, 2, '換新的一局');
  assert.ok(a.out.some((m) => m.t === 'end' && m.reason === 'raid'));
});

test('開房：重新計時的人時間到了也換局；沒有人重新計時照原本的時間換局', () => {
  const { host, a, tick } = room();
  const w = host.world;
  const pa = a.player;
  w.time = 400;
  put(pa, sewerSpot(w));
  tick();
  w.time = pa.deadline - 0.01;
  tick(3);
  assert.ok(pa.dead, '自己的時間到：失蹤');
  assert.ok(Math.abs(raidEndAt(w) - pa.deadline) < 0.1);
  tick(SIM_HZ * (NEXT_RAID_DELAY + 1));
  assert.equal(host.raidNo, 2);
  // 新的一局沒有人進下水道：照原本的時間
  assert.equal(raidEndAt(host.world), raidTime(host.world));
});

test('開房：重新計時的人原本的時間之後被打死，再幾秒換局；還活著就斷線的馬上換局；加入的人看得到原因', () => {
  const { host, a, join, tick } = room();
  const w = host.world;
  const pa = a.player;
  w.time = 400;
  put(pa, sewerSpot(w));
  tick();
  w.time = raidTime(w) + 30;
  tick();
  assert.ok(!pa.dead);
  const c = join('C');
  assert.match(c.out.find((m) => m.t === 'x')?.text ?? '', /還有人在下水道/, '加入的人看得到原因');
  assert.equal(host.roomInfo().sw, 1, '房間清單：時間到了，還有人在下水道');
  pa.hp = 1;
  pa.maxHp = 100;
  dealDamage(w, pa, 500, w.entities.find((e) => e.kind === 'npc'), WEAPONS.pistol_old);
  assert.ok(pa.dead);
  assert.ok(Math.abs(raidEndAt(w) - pa.deathTime) < 1e-9, '到他死的時候為止');
  tick(SIM_HZ * (NEXT_RAID_DELAY - 1));
  assert.equal(host.raidNo, 1);
  tick(SIM_HZ * 2);
  assert.equal(host.raidNo, 2);
  assert.equal(host.roomInfo().sw, 0);
  // 還活著就斷線：這一局馬上結束
  const r2 = room();
  r2.host.world.time = 400;
  put(r2.a.player, sewerSpot(r2.host.world));
  r2.tick();
  r2.host.world.time = raidTime(r2.host.world) + 30;
  r2.tick();
  assert.equal(r2.host.raidNo, 1);
  r2.host.message(r2.a, JSON.stringify({ t: 'bye' }));
  r2.tick(2);
  assert.equal(r2.host.raidNo, 2);
});

test('倒地的人時間到也算失蹤（以前會等到換局被當成撤離）；失蹤的人保了險的全部送回來，被打死的只拿回屍體上還在的', () => {
  const host = new GameHost({ seed: 7, code: '123456', map: 'city', mode: 'coop' });
  const sess = (name) => {
    const s = host.connect(() => {}, () => {});
    host.hello(s, { t: 'hello', v: GAME_VERSION, code: '123456', name });
    return s;
  };
  const a = sess('A');
  const b = sess('B');
  const c = sess('C');
  const w = host.world;
  for (const e of w.entities) if (e.kind !== 'player') e.frozen = true;
  const npc = w.entities.find((e) => e.kind === 'npc');
  // A：下水道重新計時之後倒地，自己的時間到
  w.time = 400;
  put(a.player, sewerSpot(w));
  host.tick();
  // C：晚一點下去（時間比 A 晚到；合作模式隊友都倒了、死了就救不起來，要留一個站著的）
  w.time = 500;
  put(c.player, { x: sewerSpot(w).x, y: sewerSpot(w).y });
  host.tick();
  assert.ok(c.player.deadline > a.player.deadline);
  dealDamage(w, a.player, 1000, npc, WEAPONS.pistol_old);
  assert.ok(a.player.downed && !a.player.dead, 'A 倒地');
  // B：沒進下水道，原本的時間到的時候倒在地上
  dealDamage(w, b.player, 1000, npc, WEAPONS.pistol_old);
  assert.ok(b.player.downed);
  for (const p of [a.player, b.player]) p.downed.t = 1e6; // 不會自己流血死
  w.time = raidTime(w) - 0.01;
  host.tick();
  host.tick();
  assert.ok(b.player.dead && !b.player.downed, 'B：倒地也失蹤');
  assert.match(b.player.result.title, /失蹤/);
  assert.ok(!a.player.dead, 'A 還有自己的時間');
  w.time = a.player.deadline - 0.01;
  host.tick();
  host.tick();
  assert.ok(a.player.dead && !a.player.downed, 'A：自己的時間到，倒地也失蹤');
  // 保險：失蹤的沒有屍體，全部送回來
  a.insTokens = new Set(['t1', 't2']);
  assert.deepEqual(host.claimInsurance(a).sort(), ['t1', 't2']);
  assert.deepEqual(host.claimInsurance(a), [], '只算一次');
  // 被打死的（有屍體）：只拿回屍體上還在的
  const r = room();
  r.a.insTokens = new Set(['x1']);
  r.a.player.hp = 1;
  r.a.player.maxHp = 100;
  dealDamage(r.host.world, r.a.player, 1000, r.host.world.entities.find((e) => e.kind === 'npc'), WEAPONS.pistol_old);
  assert.ok(r.a.player.dead && r.a.player.corpse !== undefined);
  assert.deepEqual(r.host.claimInsurance(r.a), []);
});

test('伺服器：一個人在下水道重新計時，原本的時間過了還在；他撤離之後房間沒人，幾秒後開新的一局', () => {
  const srv = new GameServer({ seed: 11, code: '654321' });
  const conn = { inbox: [], closed: false };
  conn.link = srv.connect((t) => conn.inbox.push(JSON.parse(t)), () => (conn.closed = true));
  const say = (m) => srv.message(conn.link, JSON.stringify(m));
  say({ t: 'hello', v: GAME_VERSION, code: '654321', name: 'A', room: 'city' });
  const city = srv.rooms.get('city');
  const w = city.world;
  const tick = (n = 1) => {
    for (let i = 0; i < n; i++) {
      if (i % SIM_HZ === 0) say({ t: 'p' });
      srv.tick();
    }
  };
  const pa = w.players[0];
  calm(w);
  w.time = 100;
  put(pa, sewerSpot(w));
  tick();
  assert.ok(pa.deadline > raidTime(w));
  w.time = raidTime(w) + 60;
  tick(SIM_HZ * (NEXT_RAID_DELAY + 2));
  assert.equal(city.raidNo, 1, '他還在：不換局');
  assert.equal(city.roomInfo().sw, 1);
  // 房間清單（伺服器送來的）：只收 1
  assert.deepEqual(cleanRooms([{ id: 'city', sw: 1 }, { id: 'mine', sw: '1' }, { id: 'forest' }]).map((r) => r.sw), [true, false, false]);
  powerOn(w, pa);
  put(pa, extractDefs(w).find((e) => e.id === 'E7'));
  tick(SIM_HZ * (EXTRACT_HOLD + 0.5));
  assert.ok(pa.result?.extracted);
  assert.equal(w.players.length, 0, '撤離了：房間沒人');
  assert.equal(city.raidNo, 1, '先讓他看到結果');
  tick(SIM_HZ * NEXT_RAID_DELAY);
  assert.equal(city.raidNo, 2, '開新的一局');
});

test('連線：加入的人收到自己重新計算過的時間（壞掉的數字不採用）；別人收不到他的時間', () => {
  const { host, a, b } = room();
  const w = host.world;
  put(a.player, sewerSpot(w));
  w.time = 500;
  host.tick();
  const mine = createMirror(7, a.player.id, 'city');
  applySnapshot(mine, host.snapshot(a, [], []));
  assert.ok(Math.abs(mine.player.deadline - a.player.deadline) < 0.01);
  assert.ok(Math.abs(timeLeftFor(mine, mine.player) - timeLeftFor(w, a.player)) < 0.1);
  const theirs = createMirror(7, b.player.id, 'city');
  applySnapshot(theirs, host.snapshot(b, [], []));
  assert.equal(theirs.player.deadline, undefined);
  for (const dl of ['9', -5, Infinity, 1e9, { a: 1 }]) {
    const bad = createMirror(7, 1, 'city');
    applySnapshot(bad, { t: 's', k: 1, me: { id: 1, x: 5, y: 5, dl } });
    assert.equal(bad.player.deadline, undefined, String(dl));
  }
  // 別人收不到（不知道誰進了下水道）
  assert.ok(!JSON.stringify(host.snapshot(b, [], [])).includes('"dl"'));
});
