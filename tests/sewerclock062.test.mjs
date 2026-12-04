import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput } from '../src/sim/world.js';
import { inSewer } from '../src/sim/zones.js';
import { raidTime, timeLeft, raidElapsed, raidEndAt, clockReset, extractDefs, extractStatus, TIMED_OPEN } from '../src/sim/raid.js';
import { GameHost } from '../src/net/host.js';
import { GameServer } from '../src/net/server.js';
import { dealDamage } from '../src/sim/combat.js';
import { WEAPONS } from '../src/data/items.js';
import { createMirror, applySnapshot } from '../src/net/client.js';
import { NEXT_RAID_DELAY, JOIN_MIN_LEFT } from '../src/net/protocol.js';
import { GAME_VERSION, SIM_HZ } from '../src/config.js';
import { carried as carriedOf } from '../src/sim/insurance.js'; // 1.48.2

// 0.62：這一局第一次有人進城市下水道，整局的時間一起重新計算（再一整局；船、直升機也照新的時間），一局只算一次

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
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 0.1, `${msg ?? ''} ${a} ≈ ${b}`);

test('第一次進下水道：整局的時間重新計算（再一整局），之後出去再進來不會再算', () => {
  const w = createWorld(7, null, { map: 'city' });
  calm(w);
  const p = w.player;
  const street = { x: p.x, y: p.y };
  steps(w);
  assert.equal(clockReset(w), false, '在街上：照原本的時間');
  w.time = 600;
  put(p, sewerSpot(w));
  steps(w);
  assert.equal(clockReset(w), true);
  near(timeLeft(w), raidTime(w), '從現在起再一整局');
  near(raidEndAt(w), 600 + raidTime(w));
  // 爬出去、過一陣子再下來：不會再算
  const at = w.raid.clockAt;
  put(p, street);
  steps(w);
  w.time = 1200;
  put(p, sewerSpot(w));
  steps(w, 3);
  assert.equal(w.raid.clockAt, at);
  // 原本的時間到了還在；新的時間到才失蹤
  w.time = raidTime(w) + 1;
  steps(w);
  assert.ok(!p.dead);
  w.time = raidEndAt(w) - 0.01;
  steps(w, 3);
  assert.ok(p.dead);
  assert.match(p.result.title, /失蹤/);
});

test('船、直升機照新的時間：重新計算的時候直升機在就飛走，新的最後 5 分鐘再來；船照新的時間靠岸', () => {
  const w = createWorld(7, null, { map: 'city' });
  calm(w);
  const p = w.player;
  const e3 = extractDefs(w).findIndex((e) => e.id === 'E3');
  const e5 = extractDefs(w).findIndex((e) => e.id === 'E5');
  const boat = extractDefs(w)[e3].windows;
  w.time = raidTime(w) - 100;
  steps(w);
  assert.equal(w.raid.extracts[e5].open, true, '原本的最後 5 分鐘：直升機在');
  w.events.length = 0;
  put(p, sewerSpot(w));
  steps(w);
  const t0 = w.raid.clockAt;
  near(t0, raidTime(w) - 100);
  assert.equal(w.raid.extracts[e5].open, false, '時間重新計算：直升機飛走');
  assert.ok(w.events.some((e) => e.type === 'extractClose' && e.extract === 'E5'));
  near(extractStatus(w, e5).at, t0 + raidTime(w) - TIMED_OPEN, '新的最後 5 分鐘');
  // 船：照新的時間的第 9 分鐘靠岸
  assert.equal(extractStatus(w, e3).state, 'wait');
  near(extractStatus(w, e3).at, t0 + boat[0][0]);
  w.time = t0 + boat[0][0] + 1;
  steps(w);
  assert.equal(w.raid.extracts[e3].open, true, '船靠岸了');
  near(extractStatus(w, e3).left, boat[0][1] - boat[0][0] - 1, '還停幾秒');
  near(raidElapsed(w), boat[0][0] + 1);
  w.time = t0 + raidTime(w) - TIMED_OPEN + 1;
  steps(w);
  assert.equal(w.raid.extracts[e5].open, true, '直升機又來了');
});

test('原本的時間已經到了才下去（同一步）：不算，照樣失蹤', () => {
  const w = createWorld(7, null, { map: 'city' });
  calm(w);
  w.time = raidTime(w) + 1;
  put(w.player, sewerSpot(w));
  steps(w);
  assert.ok(w.player.dead);
  assert.equal(clockReset(w), false);
  // 死掉的人（觀戰中）在下水道裡也不算
  const w2 = createWorld(7, null, { map: 'city' });
  w2.player.dead = true;
  put(w2.player, sewerSpot(w2));
  steps(w2);
  assert.equal(clockReset(w2), false);
});

// 開房：A 下水道、B 在街上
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

test('開房：一個人進下水道，大家的時間一起重新計算；原本的時間過了大家都還在、還能加入；新的時間到才換局', () => {
  const { host, a, b, join, tick } = room();
  const w = host.world;
  w.time = raidTime(w) - JOIN_MIN_LEFT - 30;
  put(a.player, sewerSpot(w));
  tick();
  assert.ok(clockReset(w));
  w.time = raidTime(w) + 10;
  tick(3);
  assert.ok(!a.player.dead && !b.player.dead, '原本的時間過了：A、B 都還在');
  const c = join('C');
  assert.equal(c.stage, 'play', '還有很多時間：可以加入');
  w.time = raidEndAt(w) - 0.01;
  tick(3);
  assert.ok(a.player.dead && b.player.dead && c.player.dead, '新的時間到：大家都失蹤');
  tick(SIM_HZ * (NEXT_RAID_DELAY - 1));
  assert.equal(host.raidNo, 1);
  tick(SIM_HZ * 2);
  assert.equal(host.raidNo, 2, '換新的一局');
  assert.equal(clockReset(host.world), false, '新的一局照原本的時間');
});

test('連線：加入的人收到這一局的時間從什麼時候算起（壞掉的數字不採用）', () => {
  const { host, a, b } = room();
  const w = host.world;
  w.time = 500;
  put(a.player, sewerSpot(w));
  host.tick();
  for (const s of [a, b]) {
    const m = createMirror(7, s.player.id, 'city');
    applySnapshot(m, host.snapshot(s, [], []));
    near(m.raid.clockAt, w.raid.clockAt);
    near(timeLeft(m), timeLeft(w), '畫面上的時間和房主一樣');
  }
  for (const rc of ['9', -5, Infinity, 1e9, { a: 1 }]) {
    const bad = createMirror(7, 1, 'city');
    applySnapshot(bad, { t: 's', k: 1, rc });
    assert.equal(bad.raid.clockAt, 0, String(rc));
  }
});

test('倒地的人時間到也算失蹤（以前會等到換局被當成撤離）；失蹤的人身上還在的保險品送回來（1.48.2），被打死的只拿回屍體上還在的', () => {
  const host = new GameHost({ seed: 7, code: '123456', map: 'city', mode: 'coop' });
  const sess = (name) => {
    const s = host.connect(() => {}, () => {});
    host.hello(s, { t: 'hello', v: GAME_VERSION, code: '123456', name });
    return s;
  };
  const a = sess('A');
  sess('B'); // 站著的隊友（合作模式隊友都倒了、死了就救不起來）
  const w = host.world;
  for (const e of w.entities) if (e.kind !== 'player') e.frozen = true;
  dealDamage(w, a.player, 1000, w.entities.find((e) => e.kind === 'npc'), WEAPONS.pistol_old);
  assert.ok(a.player.downed && !a.player.dead, 'A 倒地');
  a.player.downed.t = 1e6; // 不會自己流血死
  w.time = raidTime(w) - 0.01;
  host.tick();
  host.tick();
  assert.ok(a.player.dead && !a.player.downed, '倒地也失蹤');
  assert.match(a.player.result.title, /失蹤/);
  // 保險：失蹤的沒有屍體，身上還在的送回來（1.48.2 全面審查：先丟給隊友的 t3 不送：不會變成兩份）
  a.insTokens = new Set(['t1', 't2', 't3']);
  const its = carriedOf(a.player).slice(0, 2);
  assert.equal(its.length, 2, '身上有兩樣保了險的東西');
  its[0].ins = 't1';
  its[1].ins = 't2';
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

test('伺服器：三張地圖錯開的時間照舊；市區有人進下水道，房間清單的剩餘時間跟著重新計算', () => {
  const srv = new GameServer({ seed: 11, code: '654321' });
  const conn = { inbox: [] };
  conn.link = srv.connect((t) => conn.inbox.push(JSON.parse(t)), () => {});
  srv.message(conn.link, JSON.stringify({ t: 'hello', v: GAME_VERSION, code: '654321', name: 'A', room: 'city' }));
  const city = srv.rooms.get('city');
  const w = city.world;
  calm(w);
  const before = city.roomInfo().left;
  assert.ok(before < raidTime(w), '錯開：市區一開始就過了一段時間');
  put(w.players[0], sewerSpot(w));
  srv.tick();
  near(city.roomInfo().left, raidTime(w));
});
