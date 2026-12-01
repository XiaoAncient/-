import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { TOP, SWITCH, TVAL, TVAL_IDS, CARS, LOOT_DOOR } from '../src/data/train.js';
import { PASS, PASS_TYPES, PASS_IDS, PASS_NORMAL, PASS_TROUBLE, PASS_LINE_KEYS, PASS_VOICE, passLines, passLineText } from '../src/data/trainpass.js';
import { routeMap, stationSeed, nextChoices, nextWorldRun, newRun } from '../src/sim/trainrun.js';
import { inTrain } from '../src/sim/trainloot.js';
import { spawnHordeAt } from '../src/sim/zombies.js';
import { spawnPassenger, passengerUse, passengerSit, passOut, passArrive, cleanPass, seatOf, seatsLeft, rideMul, passEncodeList, passDecodeList } from '../src/sim/trainpass.js';
import { troubleOff } from '../src/sim/traintrouble.js';
import { tradeState, trainSell } from '../src/sim/traintrade.js';
import { boxOf } from '../src/sim/traincars.js';
import { makeItem } from '../src/sim/inventory.js';
import { boardsAt, B } from '../src/sim/tiles.js';
import { Rng } from '../src/sim/rng.js';
import { cleanEvents } from '../src/net/events.js';

// 1.38.0 乘客陣營（第 11 批的第二步）：6 種新乘客、車上 4 個位子、換位子、自己躲、坐 2～4 站、特性、聲音、4 種搗蛋乘客

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
const steps = (w, n) => {
  const ev = [];
  for (let i = 0; i < n; i++) {
    stepWorldMulti(w, idle(w));
    ev.push(...w.events.splice(0));
  }
  return ev;
};
const tidx = (id) => PASS_IDS.indexOf(id);
function stationRun(type = 'loot', seed0 = 1) {
  for (let seed = seed0; seed < 3000; seed++) {
    const m = routeMap(seed);
    const c1 = m.links[0][0][0][0];
    const hit = m.links[1][c1].find(([j]) => m.cols[2][j].type === type);
    if (hit) return { ...newRun(seed), col: 2, node: hit[0], path: [0, c1, hit[0]], station: 2, mist: -1 };
  }
  return null;
}
const world = (run, players = 2) => createWorld(stationSeed(run), null, { map: TRAIN_MAP, players, run });
const living = (w) => w.entities.filter((e) => e.tpass && !e.dead);
const clear = (w) => {
  for (const e of w.entities) if (e.horde || e.tpass) e.despawn = e.dead = true;
  w.entities = w.entities.filter((e) => !e.despawn);
  w.zm.toSpawn = 0;
};

test('資料：14 種一般的（6 種新的）＋4 種搗蛋的；每一種都有聲音、每一種話都說得出來', () => {
  assert.deepEqual(PASS_IDS.slice(8, 14), ['dispatcher', 'smuggler', 'accountant', 'cook', 'police', 'nurse']);
  assert.deepEqual(PASS_TROUBLE.map((t) => PASS_IDS[t]), ['influencer', 'brat', 'drunk', 'karen']);
  assert.equal(PASS_NORMAL.length, 14);
  for (const t of PASS_TYPES) {
    assert.ok(PASS_VOICE[t.id], t.id);
    for (const k of PASS_LINE_KEYS) assert.ok(passLines(t.id, k)?.length, `${t.id} ${k}`);
  }
  assert.equal(PASS.max, 4);
  assert.deepEqual(PASS.ride, [2, 4]);
  assert.equal(PASS.seats.length, 4);
  assert.ok(passLines('granny', 'board').includes('哎呀，謝謝你啊年輕人。'));
  assert.ok(passLines('influencer', 'talk').includes('按讚訂閱開啟小鈴鐺～'));
  assert.equal(passLineText(tidx('karen'), PASS_LINE_KEYS.indexOf('talk'), 0), '我要找你們負責人！');
});

test('四個位子：生活車廂裡走得到；四個人各坐一個；司爐去駕駛室、廚師坐火爐旁邊、奧客搶床邊', () => {
  const run = stationRun('fight');
  run.pass = ['doctor', 'tech', 'hunter', 'veteran'].map((id) => ({ t: tidx(id), dest: 9 }));
  const w = world(run);
  for (const s of PASS.seats) {
    assert.ok(!w.map.isSolid(Math.floor(s.x), Math.floor(s.y)), s.k);
    assert.ok(inTrain(s, w), s.k);
  }
  const on = living(w).filter((e) => e.tpass.s === 'aboard');
  assert.equal(on.length, 4);
  assert.deepEqual(on.map((e) => e.tpass.seat).sort(), [0, 1, 2, 3]);
  // 司爐、廚師
  const r2 = stationRun('fight');
  r2.pass = [{ t: tidx('stoker'), dest: 9 }, { t: tidx('cook'), dest: 9 }];
  const w2 = world(r2);
  const stoker = living(w2).find((e) => e.tpass.t === tidx('stoker'));
  const cook = living(w2).find((e) => e.tpass.t === tidx('cook'));
  assert.ok(seatOf(stoker).x > CARS.flat.x1, '司爐在駕駛室');
  assert.equal(cook.tpass.seat, 1, '廚師在火爐旁邊');
  // 奧客：搶床邊，原本坐床邊的換一個位子
  const r3 = stationRun('fight');
  r3.pass = [{ t: tidx('doctor'), dest: 9, seat: 0 }, { t: tidx('karen'), dest: 9 }];
  const w3 = world(r3);
  const karen = living(w3).find((e) => e.tpass.t === tidx('karen'));
  const doc = living(w3).find((e) => e.tpass.t === tidx('doctor'));
  assert.equal(karen.tpass.seat, 0);
  assert.notEqual(doc.tpass.seat, 0);
  assert.equal(seatsLeft(w3), PASS.max - 1, '搗蛋乘客不佔名額');
});

test('換位子：在車上按 E 叫他跟你走，走到車上別的地方按 E「坐這裡」；下一站還坐在那裡', () => {
  const run = stationRun('fight');
  run.pass = [{ t: tidx('doctor'), dest: 9 }];
  const w = world(run);
  clear(w);
  const doc = spawnPassenger(w, { t: tidx('doctor'), dest: 9 }, PASS.seats[0].x, PASS.seats[0].y, 'aboard');
  doc.tpass.seat = 0;
  const p = w.players[0];
  Object.assign(p, { x: doc.x + 0.8, y: doc.y });
  passengerUse(w, p, doc.id);
  assert.equal(doc.tpass.s, 'follow');
  assert.equal(doc.tpass.move, true);
  // 走到平車（砲塔旁邊以外的地方；乘客走路大約每秒 2 格）
  Object.assign(p, { x: 27.5, y: TOP + 2.5 });
  steps(w, 30 * 8);
  assert.equal(doc.tpass.s, 'follow', '換位子跟著走：不會自己坐回去');
  assert.ok(passengerSit(w, p, doc.id));
  assert.equal(doc.tpass.s, 'aboard');
  assert.deepEqual(seatOf(doc), { x: 27.5, y: TOP + 2.5 });
  steps(w, 30 * 3);
  assert.ok(Math.hypot(doc.x - 27.5, doc.y - TOP - 2.5) < 0.5, '走過去坐');
  w.zm.train.next = nextChoices(w.zm.train.run)[0].node;
  const next = nextWorldRun(w);
  assert.equal(next.pass[0].x, 27.5);
  const d = createWorld(stationSeed(next), null, { map: TRAIN_MAP, players: 2, run: next });
  const again = living(d)[0];
  assert.ok(Math.hypot(again.x - 27.5, again.y - TOP - 2.5) < 0.1, '下一站還坐在那裡');
  // 車外不能叫他坐
  passengerUse(d, d.players[0], again.id);
  Object.assign(d.players[0], { x: 30.5, y: TOP + 9.5 });
  assert.equal(passengerSit(d, d.players[0], again.id, 30.5, TOP + 9.5), false);
});

test('殭屍爬進來靠近 3 格：躲到離牠遠的地方；老奶奶跑不動、退伍軍人留下來打', () => {
  const run = stationRun('fight');
  const w = world(run);
  clear(w);
  const mk = (id, seat) => {
    const e = spawnPassenger(w, { t: tidx(id), dest: 9 }, PASS.seats[seat].x, PASS.seats[seat].y, 'aboard');
    e.tpass.seat = seat;
    return e;
  };
  const doc = mk('doctor', 0);
  const granny = mk('granny', 3);
  const z = spawnHordeAt(w, 'zombie', w.zm.windows[0], doc.x + 1.5, doc.y);
  Object.assign(z, { zstate: 'in', frozen: true, hp: 1e6, maxHp: 1e6 });
  const ev = steps(w, 30 * 3);
  assert.ok(Math.hypot(doc.x - z.x, doc.y - z.y) > 3, '醫生躲開了');
  assert.ok(ev.some((q) => q.type === 'tpsay' && q.id === doc.id && PASS_LINE_KEYS[q.line] === 'near'), '喊有殭屍');
  const z2 = spawnHordeAt(w, 'zombie', w.zm.windows[0], granny.x + 1.2, granny.y);
  Object.assign(z2, { zstate: 'in', frozen: true, hp: 1e6, maxHp: 1e6 });
  const gx = granny.x;
  steps(w, 30 * 2);
  assert.ok(Math.abs(granny.x - gx) < 0.3, '老奶奶跑不動');
});

test('坐 2～4 站；坐越久給越多；醫生＋護士、廚師；鐵匠血多；小孩看到殭屍會哭（老奶奶在就不哭）', () => {
  assert.equal(rideMul({ from: 2, dest: 4 }), 1);
  assert.equal(rideMul({ from: 2, dest: 6 }), 1.5);
  const run = stationRun('fight');
  run.parts = 0;
  run.pass = [{ t: tidx('tech'), dest: run.station, from: run.station - 4 }, { t: tidx('doctor'), dest: 9 }, { t: tidx('nurse'), dest: 9 }, { t: tidx('cook'), dest: 9 }];
  const w = world(run);
  const [a, b] = w.players;
  a.hp = 10;
  a.bleeding = true;
  b.hp = 50;
  const ev = steps(w, 2);
  assert.equal(w.zm.train.run.parts >= Math.round(25 * 1.5), true, `鐵路技師坐了 4 站：零件 ${w.zm.train.run.parts}`);
  assert.equal(a.bleeding, false, '護士幫血最少的止血');
  assert.ok(ev.some((q) => q.type === 'tnurse' && q.id === a.id && q.n === Math.round(PASS.nurse * PASS.medPair * 100)));
  assert.ok(ev.filter((q) => q.type === 'tpassheal').length >= 2, '醫生、廚師');
  // 鐵匠
  const sm = spawnPassenger(w, { t: tidx('smith'), dest: 9 }, 15.5, TOP + 2.5, 'aboard');
  assert.equal(sm.maxHp, PASS.hp * PASS.smithHp);
  // 小孩哭
  const r2 = stationRun('fight');
  const v = world(r2);
  clear(v);
  const kid = spawnPassenger(v, { t: tidx('child'), dest: 9 }, PASS.seats[3].x, PASS.seats[3].y, 'aboard');
  const z = spawnHordeAt(v, 'zombie', v.zm.windows[0], kid.x + 4, kid.y);
  Object.assign(z, { zstate: 'in', frozen: true, hp: 1e6, maxHp: 1e6 });
  const e1 = steps(v, 30 * 4);
  assert.ok(e1.some((q) => q.type === 'noise' && q.noise?.sourceId === kid.id && q.noise.kind === 'shout'), '小孩哭（殭屍聽得到）');
  spawnPassenger(v, { t: tidx('granny'), dest: 9 }, PASS.seats[0].x, PASS.seats[0].y, 'aboard').tpass.seat = 0;
  const e2 = steps(v, 30 * 4);
  assert.ok(!e2.some((q) => q.type === 'noise' && q.noise?.sourceId === kid.id && q.noise.kind === 'shout'), '老奶奶在：不哭');
});

test('警察先打正在咬乘客的；調度員：轉轍器便宜一半；帳房：貴重品多兩成；走私販：商人多一樣貨', () => {
  const run = stationRun('fight');
  const w = world(run);
  clear(w);
  for (const p of w.players) Object.assign(p, { x: 33.5, y: TOP + 2.5, hp: 1e9, maxHp: 1e9 });
  const cop = spawnPassenger(w, { t: tidx('police'), dest: 9 }, PASS.seats[2].x, PASS.seats[2].y, 'aboard');
  cop.tpass.seat = 2;
  const kid = spawnPassenger(w, { t: tidx('granny'), dest: 9 }, PASS.seats[0].x, PASS.seats[0].y, 'aboard');
  kid.tpass.seat = 0;
  const far = spawnHordeAt(w, 'zombie', w.zm.windows[0], cop.x + 2.2, cop.y - 1);
  const biter = spawnHordeAt(w, 'zombie', w.zm.windows[0], kid.x + 0.45, kid.y);
  for (const z of [far, biter]) Object.assign(z, { zstate: 'in', frozen: true, hp: 1e6, maxHp: 1e6 });
  steps(w, 30 * 2);
  assert.ok(biter.hp < 1e6, '打咬人的');
  assert.equal(far.hp, 1e6, '近的那隻先不管');
  // 調度員
  const r = { ...newRun(3) };
  const sw = nextChoices(r).find((o) => o.sw);
  if (sw) {
    assert.equal(sw.sw, SWITCH.parts);
    assert.equal(nextChoices({ ...r, dispatch: true }).find((o) => o.sw).sw, Math.ceil(SWITCH.parts * PASS.dispatch));
  }
  // 帳房
  const T = w.zm.train;
  T.phase = 'route';
  T.shop = tradeState(5);
  const p = w.players[0];
  const id = TVAL_IDS[0];
  p.inv.push(makeItem(w, id, 3));
  T.run.parts = 0;
  spawnPassenger(w, { t: tidx('accountant'), dest: 9 }, PASS.seats[1].x, PASS.seats[1].y, 'aboard');
  w.tick++; // 乘客名單每一步算一次（剛生出來的下一步才算）
  assert.ok(trainSell(w, p.id, 0));
  assert.equal(T.run.parts, Math.round(3 * TVAL[id][0] * PASS.accountant));
  // 走私販
  let more = 0;
  for (let s = 1; s < 30; s++) if (tradeState(s, true).length === tradeState(s).length + 1) more++;
  assert.ok(more >= 25, `${more}`);
});

test('搗蛋乘客：四成的車站在外面、跑過來黏著你；按 E 趕不走；你上車他就上車；不佔位子', () => {
  let n = 0;
  let has = 0;
  for (let s = 1; n < 50 && s < 4000; s++) {
    const run = stationRun('loot', s);
    if (!run) break;
    s = run.seed;
    n++;
    const w = world(run);
    const tr = living(w).filter((e) => PASS_TYPES[e.tpass.t].trouble);
    assert.ok(tr.length <= 1);
    if (!tr.length) continue;
    has++;
    assert.equal(tr[0].tpass.s, 'follow', '一出現就黏人');
    assert.ok(!inTrain(tr[0], w));
  }
  assert.ok(has / n > 0.22 && has / n < 0.6, `${has}/${n}`);
  // 黏著、趕不走、上車
  const run = stationRun('loot');
  const w = world(run);
  clear(w);
  const p = w.players[0];
  Object.assign(p, { x: 21.5, y: TOP + 3.5 });
  const e = spawnPassenger(w, { t: tidx('brat'), dest: 9 }, 21.5, TOP + 7.5, 'wait');
  w.map.setBlock(LOOT_DOOR.x, LOOT_DOOR.y, B.DOOR_OPEN); // 車門打開
  passengerUse(w, p, e.id);
  assert.ok(w.events.some((q) => q.type === 'notice' && /趕不走/.test(q.text)));
  steps(w, 30 * 5);
  assert.equal(e.tpass.s, 'aboard', '跟著上車');
  assert.equal(e.tpass.seat, -1, '不佔位子');
  assert.equal(seatsLeft(w), PASS.max);
});

test('搗蛋乘客搞事：酒鬼偷喝燃料、熊孩子拔木板、網紅直播引來殭屍；下車偷東西、搞破壞', () => {
  const run = stationRun('fight');
  const w = world(run);
  clear(w);
  const T = w.zm.train;
  T.run.fuel = 5;
  const drunk = spawnPassenger(w, { t: tidx('drunk'), dest: 9 }, 18.5, TOP + 3.5, 'aboard');
  drunk.tpass.prankT = 0.1;
  const ev = steps(w, 30 * 2);
  assert.ok(T.run.fuel < 5, '偷喝燃料');
  assert.ok(ev.some((q) => q.type === 'tprank' && q.id === drunk.id));
  // 熊孩子
  const brat = spawnPassenger(w, { t: tidx('brat'), dest: 9 }, 18.5, TOP + 3.5, 'aboard');
  const total = () => w.zm.windows.reduce((s, q) => s + boardsAt(w.map.getBlock(q.x, q.y)), 0);
  let n0 = total();
  let pulled = false;
  for (let i = 0; i < 20 && !pulled; i++) {
    brat.tpass.prankT = 0.01;
    steps(w, 2);
    pulled = total() < n0;
  }
  assert.ok(pulled, '拔了一片木板（或拉汽笛：多試幾次）');
  // 網紅：在打的時候直播太大聲，多引來殭屍
  w.zm.state = 'active';
  T.phase = 'fight';
  const inf = spawnPassenger(w, { t: tidx('influencer'), dest: 9 }, 18.5, TOP + 3.5, 'aboard');
  inf.tpass.prankT = 0.01;
  const pe = steps(w, 2);
  assert.equal(T.streamN, 1, '多引來一隻');
  assert.ok(pe.some((q) => q.type === 'tprank' && q.id === inf.id && q.k === 5));
  // 下車
  const rng = new Rng(3);
  T.run.parts = 30;
  n0 = total();
  troubleOff(w, { t: tidx('karen'), dest: 2 }, rng);
  assert.equal(T.run.parts, 20);
  assert.ok(total() < n0, '踹掉一扇窗的木板');
  T.run.fuel = 3;
  troubleOff(w, { t: tidx('drunk'), dest: 2 }, rng);
  assert.equal(T.run.fuel, 2);
  const box = boxOf(w);
  box.items.push(makeItem(w, 'med_bandage', 1), makeItem(w, 'loot_cloth', 1));
  troubleOff(w, { t: tidx('influencer'), dest: 2 }, rng);
  assert.ok(!box.items.some((it) => it.id === 'med_bandage'), '網紅拿走藥');
  troubleOff(w, { t: tidx('brat'), dest: 2 }, rng);
  assert.equal(box.items.length, 0, '熊孩子拿走一樣');
  assert.ok(w.events.some((q) => q.type === 'tsteal'));
  // 下車不給報酬、不加好感
  const r2 = stationRun('fight');
  r2.parts = 0;
  r2.pass = [{ t: tidx('drunk'), dest: r2.station }];
  const v = world(r2);
  steps(v, 2);
  assert.equal(v.zm.train.run.parts, 0);
});

test('連線：說話的事件、乘客名單（4 個＋搗蛋的＋跟著走的）、旅程的乘客（4＋1）', () => {
  const c = cleanEvents([{ type: 'tpsay', id: 4, pt: tidx('granny'), line: 3, v: 0, x: 10, y: 20 }, { type: 'tprank', id: 4, pt: tidx('brat'), k: 3, x: 1, y: 2 }, { type: 'tsteal', pt: tidx('brat'), item: 'med_bandage' }], 100, 100);
  assert.equal(c.length, 3);
  assert.equal(c[0].line, 3);
  const list = [...PASS_NORMAL.slice(0, 6), PASS_TROUBLE[0], PASS_TROUBLE[1]].map((t) => ({ t, dest: 5 }));
  const cp = cleanPass(list);
  assert.equal(cp.length, 5);
  assert.equal(cp.filter((r) => PASS_TYPES[r.t].trouble).length, 1);
  const w = world(stationRun('fight'));
  clear(w);
  for (const t of [0, 1, 2, 3]) spawnPassenger(w, { t, dest: 9 }, 15.5, TOP + 2.5, 'aboard');
  spawnPassenger(w, { t: PASS_TROUBLE[2], dest: 9 }, 15.5, TOP + 2.5, 'aboard');
  assert.equal(passDecodeList(passEncodeList(w)).length, 5);
  const out = passOut(w);
  assert.equal(out.pass.length, 5);
});
