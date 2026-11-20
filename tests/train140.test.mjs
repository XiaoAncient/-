import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { GAME_VERSION, SIM_HZ } from '../src/config.js';
import { ROUTE, LINES, SEGS, SEG, segOf, PARTS, MILES, MILE_KINDS } from '../src/data/train.js';
import { newRun, stationSeed, routeMap, fightOf, nextChoices, nextWorldRun, cleanRun, publicRun, stationOf, nextSeg } from '../src/sim/trainrun.js';
import { trainDeposit } from '../src/sim/trainloot.js';
import { makeItem } from '../src/sim/inventory.js';
import { dealDamage } from '../src/sim/combat.js';
import { GameServer } from '../src/net/server.js';
import { NetClient } from '../src/net/client.js';

// 1.4.0 一整趟分三段（林場線 → 市區線 → 海港線）：段尾的 Boss 打完換下一段，第三段打完才通關；第二、三段更難、零件多一點

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
function clearFight(w) {
  for (let i = 0; i < SIM_HZ * 900 && !w.zm.over && w.zm.train.phase === 'fight'; i++) {
    stepWorldMulti(w, idle(w));
    for (const p of w.players) if (!p.dead) p.hp = p.maxHp;
    w.zm.train.run.boiler = 1e9;
    for (const e of w.entities) if (e.horde && !e.dead && w.time - (e.bornT ??= w.time) > 2) dealDamage(w, e, 1e6, w.players[0], { name: '測試', rarity: 'common' }, { bleed: 0 });
  }
}
const endRun = (seed, seg) => ({ ...newRun(seed), seg, col: ROUTE.cols - 1, node: 0, path: Array(ROUTE.cols).fill(0), station: 9 + (seg - 1) * 10, mist: 0 });

test('三條線：上一段的終點是下一段的起點；每一段的路線圖用自己的站名', () => {
  assert.equal(LINES.length, SEGS);
  for (let i = 1; i < SEGS; i++) assert.equal(LINES[i].start, LINES[i - 1].end);
  assert.equal(LINES[SEGS - 1].end, '海港站');
  for (let seg = 1; seg <= SEGS; seg++) {
    const m = routeMap(5, seg);
    assert.equal(m.line, LINES[seg - 1].name);
    assert.equal(m.cols[0][0].name, LINES[seg - 1].start);
    assert.equal(m.cols.at(-1)[0].name, LINES[seg - 1].end);
    const mid = m.cols.slice(1, -1).flat().map((n) => n.name);
    for (const name of mid) assert.ok(LINES[seg - 1].names.includes(name), `${name} 是 ${LINES[seg - 1].name} 的站`);
  }
});

test('第二、三段更難：殭屍 ×1.4、×1.8，強 2、4 級；零件 ×1.2、×1.4', () => {
  assert.deepEqual(SEG.map((s) => s.count), [1, 1.4, 1.8]);
  const at = (seg) => {
    for (let seed = 1; seed < 500; seed++) {
      const m = routeMap(seed, seg);
      const j = m.cols[1].findIndex((n) => n.type === 'fight');
      if (j >= 0) return { ...newRun(seed), seg, col: 1, node: j, path: [0, j], station: 1, mist: -2 };
    }
    return null;
  };
  const f1 = fightOf(at(1));
  const f3 = fightOf({ ...at(1), seg: 3 });
  assert.equal(f3.diff[0], f1.diff[0] + SEG[2].diff);
  assert.ok(Math.abs(f3.count[0] / f1.count[0] - 1.8) < 0.1, `${f1.count[0]} → ${f3.count[0]}`);
  assert.equal(segOf({ seg: 9 }), SEG[2]);
  assert.equal(segOf({}), SEG[0]);
  // 帶回車上的一袋零件
  const w = createWorld(stationSeed(at(1)), null, { map: TRAIN_MAP, players: 1, run: { ...at(1), seg: 3 } });
  const p = w.players[0];
  p.inv.push(makeItem(w, 'train_parts', 1));
  const before = w.zm.train.run.parts;
  trainDeposit(w);
  assert.equal(w.zm.train.run.parts - before, Math.round(PARTS.bag * 1.4));
});

test('第一段的終點站：打倒 Boss 不通關，換到第二段（這一站是起點，霧重新在後面），選獎勵、投票開往第二段的第 1 欄', () => {
  const w = createWorld(stationSeed(endRun(11, 1)), null, { map: TRAIN_MAP, players: 1, run: endRun(11, 1) });
  const T = w.zm.train;
  assert.equal(T.station.type, 'end');
  const ev = [];
  for (let i = 0; i < 1; i++) {
    clearFight(w);
    ev.push(...w.events);
  }
  assert.equal(w.zm.over, null, '還沒通關');
  assert.equal(T.run.seg, 2);
  assert.deepEqual([T.run.col, T.run.node, T.run.path], [0, 0, [0]]);
  assert.equal(T.run.mist, -ROUTE.startGap);
  assert.equal(T.phase, 'route');
  assert.ok(T.rewards && Object.keys(T.rewards).length, '有獎勵可以選');
  assert.ok(w.events.some((e) => e.type === 'tseg' && e.seg === 2) || ev.some((e) => e.type === 'tseg'));
  const choices = nextChoices(T.run);
  assert.ok(choices.length >= 1);
  for (const o of choices) assert.equal(routeMap(T.run.seed, 2).cols[1][o.node].type, 'fight', '第二段第 1 欄都是戰鬥');
  // 開過去：第二段第 1 欄的站
  T.next = choices[0].node;
  const drive = nextWorldRun(w);
  assert.equal(drive.seg, 2);
  const dw = createWorld(stationSeed(drive), null, { map: TRAIN_MAP, players: 1, run: drive });
  dw.zm.train.next = drive.drive.to;
  dw.zm.train.drive.done = dw.zm.train.drive.dist;
  const arrive = nextWorldRun(dw);
  assert.equal(arrive.seg, 2);
  assert.equal(arrive.col, 1);
  const st = stationOf(arrive);
  assert.ok(LINES[1].names.includes(st.name), `${st.name} 是市區線的站`);
});

test('第三段的終點站：打倒 Boss 才通關（Boss +10、通關 +20）；第一段的只有 Boss +10', () => {
  const w = createWorld(stationSeed(endRun(13, 3)), null, { map: TRAIN_MAP, players: 1, run: endRun(13, 3) });
  const ev = [];
  for (let i = 0; i < SIM_HZ * 900 && !w.zm.over; i++) {
    stepWorldMulti(w, idle(w));
    ev.push(...w.events.splice(0));
    for (const p of w.players) if (!p.dead) p.hp = p.maxHp;
    w.zm.train.run.boiler = 1e9;
    for (const e of w.entities) if (e.horde && !e.dead && w.time - (e.bornT ??= w.time) > 2) dealDamage(w, e, 1e6, w.players[0], { name: '測試', rarity: 'common' }, { bleed: 0 });
  }
  assert.equal(w.zm.over?.won, true);
  const miles = (k) => ev.filter((e) => e.type === 'tmile' && e.k === MILE_KINDS.indexOf(k)).length;
  assert.equal(miles('boss'), 1);
  assert.equal(miles('clear'), 1);
  assert.match(w.players[0].result.title, /通關！開到了海港站/);
  const one = createWorld(stationSeed(endRun(13, 1)), null, { map: TRAIN_MAP, players: 1, run: endRun(13, 1) });
  const ev1 = [];
  for (let i = 0; i < SIM_HZ * 900 && one.zm.train.phase === 'fight'; i++) {
    stepWorldMulti(one, idle(one));
    ev1.push(...one.events.splice(0));
    for (const p of one.players) if (!p.dead) p.hp = p.maxHp;
    one.zm.train.run.boiler = 1e9;
    for (const e of one.entities) if (e.horde && !e.dead && one.time - (e.bornT ??= one.time) > 2) dealDamage(one, e, 1e6, one.players[0], { name: '測試', rarity: 'common' }, { bleed: 0 });
  }
  assert.equal(ev1.filter((e) => e.type === 'tmile' && e.k === MILE_KINDS.indexOf('boss')).length, 1);
  assert.equal(ev1.filter((e) => e.type === 'tmile' && e.k === MILE_KINDS.indexOf('clear')).length, 0, '第一段不算通關');
  assert.equal(MILES.clear, 20);
});

test('旅程檢查：第幾段照送來的（1～3），亂送的夾回去；路線圖照那一段檢查', () => {
  const r = { ...publicRun({ ...newRun(5), seg: 2 }) };
  assert.equal(cleanRun(r).seg, 2);
  assert.equal(cleanRun({ ...r, seg: 7 }).seg, 3);
  assert.equal(cleanRun({ ...r, seg: 'x' }).seg, 1);
  assert.equal(nextSeg({ zm: { train: { run: { ...newRun(5), seg: 3 } } }, events: [] }), false, '第三段之後沒有了');
});

test('連線：換段的時候（同一個世界）加入的人跟著換到下一段的路線圖', () => {
  const srv = new GameServer({ seed: 91, code: '140001' });
  const ks = ['A', 'B'].map((name) => {
    const k = { inbox: [] };
    k.link = srv.connect((t) => k.inbox.push(JSON.parse(t)), () => {});
    k.say = (m) => srv.message(k.link, JSON.stringify(m));
    k.say({ t: 'hello', v: GAME_VERSION, code: '140001', name, room: TRAIN_MAP });
    return k;
  });
  srv.tick();
  ks[1].say({ t: 'ready', on: true });
  srv.tick();
  ks[0].say({ t: 'start' });
  srv.tick();
  const host = srv.rooms.get(TRAIN_MAP);
  const mir = new NetClient({ host: 'x', port: 1, code: '0', name: 'B' });
  mir.handle(ks[1].inbox.find((m) => m.t === 'w'));
  const T = host.world.zm.train;
  T.run.col = 3;
  T.run.node = 0;
  T.run.path = [0, 0, 0, 0];
  nextSeg(host.world);
  for (let i = 0; i < 3; i++) {
    srv.tick();
    for (const m of ks[1].inbox.splice(0)) if (m.t === 's') mir.handle(m);
  }
  const R = mir.world.zm.train.run;
  assert.equal(R.seg, 2);
  assert.deepEqual([R.col, R.node, R.path], [0, 0, [0]]);
  assert.equal(R.mist, T.run.mist);
  srv.stop?.();
});
