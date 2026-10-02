import test from 'node:test';
import assert from 'node:assert/strict';
import { GameHost } from '../src/net/host.js';
import { createMirror, applySnapshot } from '../src/net/client.js';
import { MAX_PLAYERS, HELLO_TIMEOUT, NEXT_RAID_DELAY, cleanName, mergeInputs, holdInput } from '../src/net/protocol.js';
import { emptyInput } from '../src/sim/world.js';
import { B, OPAQUE } from '../src/sim/tiles.js';
import { lineClear } from '../src/sim/visibility.js';
import { GAME_VERSION, DEFAULT_SEED, SIM_HZ } from '../src/config.js';
import { EXTRACTS, EXTRACT_HOLD, RAID_TIME } from '../src/data/raid.js';

const CODE = '123456';

// 假的連線：送出去的訊息存在 inbox
function client(host) {
  const c = { inbox: [], closed: false };
  c.sess = host.connect((text) => c.inbox.push(JSON.parse(text)), () => (c.closed = true));
  c.say = (msg) => host.message(c.sess, typeof msg === 'string' ? msg : JSON.stringify(msg));
  c.join = (name = '小明', extra = {}) => c.say({ t: 'hello', v: GAME_VERSION, code: CODE, name, ...extra });
  c.last = (t) => [...c.inbox].reverse().find((m) => m.t === t);
  return c;
}

let shared = null;
function host() {
  // 產生地圖比較花時間：大部分測試共用同一個房主，需要乾淨狀態的另外開
  return new GameHost({ seed: DEFAULT_SEED, code: CODE });
}
function sharedHost() {
  shared ??= host();
  return shared;
}

test('加入：版本、房號都對才能進來，拿到自己的編號和地圖種子', () => {
  const h = host();
  const a = client(h);
  a.join();
  const w = a.last('w');
  assert.ok(w, '應該收到歡迎訊息');
  assert.equal(w.seed, DEFAULT_SEED);
  assert.equal(h.world.byId.get(w.id).name, '小明');
  const bad = client(h);
  bad.say({ t: 'hello', v: '0.0.1', code: CODE });
  assert.match(bad.last('x').text, /版本不同/);
  assert.equal(bad.closed, true);
  const wrong = client(h);
  wrong.say({ t: 'hello', v: GAME_VERSION, code: '000000' });
  assert.match(wrong.last('x').text, /房號/);
  assert.equal(h.world.players.length, 1);
});

test(`最多 ${MAX_PLAYERS} 人`, () => {
  const h = host();
  for (let i = 0; i < MAX_PLAYERS; i++) client(h).join(`P${i}`);
  const late = client(h);
  late.join('太晚了');
  assert.match(late.last('x').text, /房間滿了/);
  assert.equal(h.world.players.length, MAX_PLAYERS);
});

test('亂送東西：解析不了、格式不對會被記違規，太多次就斷線；第一則不是 hello 直接斷線', () => {
  const h = sharedHost();
  const a = client(h);
  a.say('{"t":"in"');
  assert.equal(a.closed, true, '還沒 hello 就亂送：直接斷線');
  const b = client(h);
  b.join('阿華');
  for (const junk of ['not json', '[]', 'null', '{"t":5}', '{"t":"hack"}']) b.say(junk);
  assert.equal(b.closed, true);
  assert.ok(!h.world.players.some((p) => p.name === '阿華'), '斷線的人從這一局消失');
});

test('一直洗版會被斷線；網路卡了幾秒、累積的輸入一起湧進來不會', () => {
  const h = sharedHost();
  const a = client(h);
  a.join('洗版');
  for (let i = 0; i < 3000; i++) a.say({ t: 'in', i: emptyInput() });
  assert.equal(a.closed, true);
  // 正常的人：卡了 5 秒，300 則輸入一起到
  const b = client(h);
  b.join('卡住');
  for (let i = 0; i < 300; i++) b.say({ t: 'in', i: emptyInput() });
  h.tick();
  assert.equal(b.closed, false);
});

test(`連上之後 ${HELLO_TIMEOUT} 秒內沒送 hello 就斷線`, () => {
  const h = host();
  const a = client(h);
  for (let i = 0; i < (HELLO_TIMEOUT + 1) * SIM_HZ; i++) h.tick();
  assert.equal(a.closed, true);
});

test('名字：去掉控制字元和方向控制字元，最多 12 個字', () => {
  assert.equal(cleanName('  小明\u0000‮  '), '小明');
  assert.equal(cleanName('一二三四五六七八九十甲乙丙'), '一二三四五六七八九十甲乙');
  assert.equal(cleanName(''), '玩家');
  assert.equal(cleanName({}), '玩家');
});

test('輸入合併：剛按下的鍵不會漏掉，也不會重複', () => {
  const a = { ...emptyInput(), firePressed: true, actions: [{ op: 'drop', uid: 1 }] };
  const b = { ...emptyInput(), moveX: 1, actions: [{ op: 'drop', uid: 2 }] };
  const m = mergeInputs(a, b);
  assert.equal(m.firePressed, true);
  assert.equal(m.moveX, 1);
  assert.equal(m.actions.length, 2);
  const held = holdInput(m);
  assert.equal(held.firePressed, false);
  assert.equal(held.moveX, 1, '方向鍵還按著');
  assert.deepEqual(held.actions, []);
});

test('鏡像世界：玩家的輸入送到房主，房主的狀態送回來，兩邊的位置一樣', () => {
  const h = host();
  const a = client(h);
  a.join();
  const w = a.last('w');
  const mirror = createMirror(w.seed, w.id);
  const me = h.world.byId.get(w.id);
  // 找一個拾荒者放到玩家看得到的地方（出生點附近不一定有人）
  const guest = h.world.entities.find((e) => e.kind === 'npc' && !e.beast);
  const spot = [[3, 0], [-3, 0], [0, 3], [0, -3], [2, 2], [-2, -2], [2, -2], [-2, 2]].map(([dx, dy]) => [me.x + dx, me.y + dy]).find(([x, y]) => !h.world.map.isSolid(Math.floor(x), Math.floor(y)));
  guest.x = guest.px = spot[0];
  guest.y = guest.py = spot[1];
  guest.home = { x: spot[0], y: spot[1] };
  for (let i = 0; i < 90; i++) {
    a.say({ t: 'in', i: { ...emptyInput(), moveX: -1 } });
    h.tick();
    applySnapshot(mirror, a.inbox.at(-1));
  }
  assert.ok(Math.abs(mirror.player.x - me.x) < 0.01);
  assert.ok(Math.abs(mirror.player.y - me.y) < 0.01);
  assert.ok(Math.abs(mirror.player.hp - me.hp) < 0.01, '血量一樣（送的時候取到小數第三位）');
  assert.equal(mirror.player.inv.length, me.inv.length, '背包內容也送過來了');
  assert.equal(mirror.player.weapons[0].id, me.weapons[0].id);
  // 附近的拾荒者：編號、位置都和房主一樣
  // （房主只送看得到的：牆後面的不算）
  const near = h.world.entities.filter((e) => e.kind === 'npc' && Math.hypot(e.x - me.x, e.y - me.y) < 40 && h.canShow(me, e));
  assert.ok(near.length >= 1, '附近至少有一個看得到的');
  for (const n of near) {
    const m = mirror.byId.get(n.id);
    assert.ok(m, `鏡像世界應該有拾荒者 ${n.id}`);
    assert.ok(Math.abs(m.x - n.x) < 0.01 && Math.abs(m.y - n.y) < 0.01);
  }
});

test('開門：地圖的改動送給每個人；晚加入的人也拿得到已經改過的地圖', () => {
  const h = host();
  const a = client(h);
  a.join();
  const id = a.last('w').id;
  const me = h.world.byId.get(id);
  const map = h.world.map;
  // 找一扇門，站到門旁邊面向門
  let door = null;
  for (let i = 0; i < map.block.length && !door; i++) {
    if (map.block[i] !== B.DOOR) continue;
    const x = i % map.w;
    const y = Math.floor(i / map.w);
    for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
      if (!map.isSolid(x + dx, y + dy)) {
        door = { x, y, i, nx: x + dx, ny: y + dy };
        break;
      }
    }
  }
  me.x = me.px = door.nx + 0.5;
  me.y = me.py = door.ny + 0.5;
  me.angle = Math.atan2(door.y - door.ny, door.x - door.nx);
  const mirror = createMirror(h.seed, id);
  a.say({ t: 'in', i: { ...emptyInput(), interactPressed: true, aimX: door.x + 0.5, aimY: door.y + 0.5 } });
  h.tick();
  applySnapshot(mirror, a.inbox.at(-1));
  assert.equal(map.block[door.i], B.DOOR_OPEN);
  assert.equal(mirror.map.block[door.i], B.DOOR_OPEN, '鏡像世界的門也開了');
  const b = client(h);
  b.join('阿華');
  assert.ok(b.last('w').map.some(([i, blk]) => i === door.i && blk === B.DOOR_OPEN));
});

test('兩個人：看得到對方（名字也有），別人的私人訊息不會送給我', () => {
  const h = host();
  const a = client(h);
  const b = client(h);
  a.join('小明');
  b.join('阿華');
  const pa = h.world.byId.get(a.last('w').id);
  const pb = h.world.byId.get(b.last('w').id);
  pb.x = pb.px = pa.x + 5;
  pb.y = pb.py = pa.y;
  h.world.events.push({ type: 'notice', id: pb.id, text: '只給阿華看' });
  h.tick();
  const snap = a.inbox.at(-1);
  const other = snap.e.find((e) => e.i === pb.id);
  assert.ok(other, '應該看得到阿華');
  assert.equal(other.nm, '阿華');
  assert.ok(!snap.ev.some((e) => e.type === 'notice'), '阿華的提示不會送給小明');
  assert.ok(b.inbox.at(-1).ev.some((e) => e.type === 'notice' && e.text === '只給阿華看'));
});

test('畫面狀態不會太大（區網每秒 60 次也送得動）', () => {
  const h = host();
  const a = client(h);
  a.join();
  for (let i = 0; i < 30; i++) h.tick();
  const size = JSON.stringify(a.inbox.at(-1)).length;
  assert.ok(size < 12000, `一則 ${size} 字元`);
});

test('房主結束：每個人都收到結束訊息（算撤離成功）', () => {
  const h = host();
  const a = client(h);
  a.join();
  h.end('host');
  assert.equal(a.last('end').reason, 'host');
  assert.equal(a.closed, true);
});

test('鏡像世界不怕壞掉的資料', () => {
  const mirror = createMirror(DEFAULT_SEED, 999);
  const junk = [
    null, 42, 'x', { t: 's', e: 'x', b: [1, 2], c: [[1, 'pile', 'x']], ev: [null, 5, { type: 3 }], rd: 'x', me: 'x' },
    { t: 's', e: [{ i: 'x' }, { i: 5, x: 'y' }], me: { inv: { weapons: 'x', inv: [{ id: '__proto__' }, { id: 'rifle_ar', n: 1e9 }] }, lk: { id: 'x' } } },
    { t: 's', mp: [[-1, 3], [1e9, 3], ['a', 1]] },
  ];
  for (const s of junk) assert.doesNotThrow(() => applySnapshot(mirror, s));
});

test('惡意的 hello：物件、陣列轉字串時會丟例外，不能讓房主當掉', () => {
  for (const bad of ['{"t":"hello","v":{"toString":1}}', '{"t":"hello","v":[{"toString":1}]}', `{"t":"hello","v":"${GAME_VERSION}","code":{"toString":1}}`]) {
    const h = sharedHost();
    let closed = false;
    const sess = h.connect(() => {}, () => (closed = true));
    assert.doesNotThrow(() => h.message(sess, bad));
    assert.ok(closed, bad);
  }
});

test('連線中撤離成功：結果會送到那個人手上', () => {
  const h = host();
  h.world.entities = h.world.entities.filter((e) => e.kind !== 'npc');
  const a = client(h);
  a.join();
  const p = h.world.byId.get(a.last('w').id);
  const e1 = EXTRACTS[0];
  p.x = p.px = e1.x;
  p.y = p.py = e1.y;
  for (let i = 0; i < (EXTRACT_HOLD + 0.5) * SIM_HZ; i++) h.tick();
  const res = a.inbox.filter((m) => m.t === 's' && m.me && m.me.res).at(-1);
  assert.ok(res && res.me.res.extracted, '應該收到撤離成功');
  assert.ok(a.inbox.some((m) => m.t === 's' && m.ev.some((e) => e.type === 'extracted')));
});

test('換局（A 方案）：時間到大家失蹤，幾秒後自動開新的一局；還連著的人被請出去', () => {
  const h = host();
  const a = client(h);
  a.join('舊的');
  const oldId = a.last('w').id;
  const waiting = client(h); // 還沒送 hello 的連線
  h.world.time = RAID_TIME - 0.5;
  for (let i = 0; i < 60; i++) h.tick();
  assert.ok(h.world.byId.get(oldId).dead, '時間到還在裡面：失蹤');
  for (let i = 0; i < (NEXT_RAID_DELAY + 1) * SIM_HZ && h.raidNo === 1; i++) h.tick();
  assert.equal(h.raidNo, 2, '開了新的一局');
  assert.ok(h.world.time < 2);
  assert.equal(a.last('end').reason, 'raid');
  assert.equal(a.closed, true);
  const b = client(h);
  b.join('新的');
  assert.equal(h.world.byId.get(b.last('w').id).name, '新的');
  for (let i = 0; i < (HELLO_TIMEOUT + 1) * SIM_HZ; i++) h.tick();
  assert.equal(waiting.closed, true, '開新的一局之後，還沒送 hello 的連線一樣 5 秒就斷');
});

test('這一局剩不到 1 分鐘：不讓人加入，告訴他幾秒後開新的一局', () => {
  const h = host();
  h.world.time = RAID_TIME - 30;
  const a = client(h);
  a.join();
  assert.match(a.last('x').text, /秒後開始新的一局/);
  assert.equal(h.world.players.length, 0);
});

test('查詢：不加入也看得到這一局還剩多久、幾個人；房號不對查不到', () => {
  const h = host();
  client(h).join('小明');
  h.world.time = 600;
  const q = client(h);
  q.say({ t: 'info', v: GAME_VERSION, code: CODE });
  const i = q.last('i');
  assert.equal(Math.round(i.left), RAID_TIME - 600);
  assert.equal(i.players, 1);
  assert.equal(q.closed, true);
  assert.equal(h.world.players.length, 1, '查詢的人不會加入');
  const bad = client(h);
  bad.say({ t: 'info', v: GAME_VERSION, code: '000000' });
  assert.match(bad.last('x').text, /房號/);
  assert.equal(bad.sess.badCode, true, '查詢猜錯房號也算猜錯一次');
});

test('一陣子沒收到輸入（視窗縮小）：放開所有按鍵，不會一直跑、一直開槍', () => {
  const h = host();
  const a = client(h);
  a.join();
  const p = h.world.byId.get(a.last('w').id);
  a.say({ t: 'in', i: { ...emptyInput(), moveX: 1, fireHeld: true, aimX: p.x + 10, aimY: p.y } });
  for (let i = 0; i < SIM_HZ; i++) h.tick();
  const x = p.x;
  for (let i = 0; i < SIM_HZ; i++) h.tick();
  assert.ok(Math.abs(p.x - x) < 0.2, '應該停下來了');
});

test('鏡像世界：走出視野的角色拿掉，不會留下殘影', () => {
  const h = host();
  const a = client(h);
  a.join();
  const w = a.last('w');
  const mirror = createMirror(w.seed, w.id);
  h.tick();
  applySnapshot(mirror, a.inbox.at(-1));
  // 用種子產生的拾荒者，房主那邊搬到很遠的地方
  const me = h.world.byId.get(w.id);
  const npc = h.world.entities.find((e) => e.kind === 'npc' && Math.hypot(e.x - me.x, e.y - me.y) < 30);
  if (npc) {
    npc.x = npc.px = me.x + 200;
    h.tick();
    applySnapshot(mirror, a.inbox.at(-1));
    const m = mirror.byId.get(npc.id);
    assert.ok(!m || Math.hypot(m.x - me.x, m.y - me.y) > 40, '附近不應該還看得到它');
  }
});

test('各種敵人的外觀（種類）、撲咬動作會送給加入的人；亂送的種類當成拾荒者', () => {
  const h = host();
  const a = client(h);
  a.join();
  const w = a.last('w');
  const mirror = createMirror(w.seed, w.id);
  const me = h.world.byId.get(w.id);
  // 把一隻野狗搬到玩家旁邊、正在撲咬
  const dog = h.world.entities.find((e) => e.kind === 'npc' && e.type === 'dog');
  dog.x = dog.px = me.x + 3;
  dog.y = dog.py = me.y;
  dog.bite = { t: 0.1, struck: false };
  h.tick();
  const snap = a.inbox.at(-1);
  const o = snap.e.find((x) => x.i === dog.id);
  assert.equal(o.t, 'dog');
  assert.ok(o.bt > 0);
  applySnapshot(mirror, snap);
  const m = mirror.byId.get(dog.id);
  assert.equal(m.type, 'dog');
  assert.equal(m.name, '野狗');
  assert.ok(m.bite);
  // 房主亂送種類：不認得的一律當成拾荒者
  applySnapshot(mirror, { t: 's', e: [{ ...o, t: '__proto__' }], ev: [{ type: 'bite', beast: 'constructor', x: 1, y: 1 }] });
  assert.equal(mirror.byId.get(dog.id).type, 'scav');
  assert.ok(!mirror.events.some((ev) => ev.type === 'bite' && ev.beast === 'constructor'));
});

test('房主送來的事件照表檢查：壞掉的數字、不認得的種類、原型鍵都丟掉，數量有上限', async () => {
  const { cleanEvents } = await import('../src/net/events.js');
  const out = cleanEvents([
    { type: 'explode', x: 10, y: 10, radius: -1 },
    { type: 'explode', x: 'zz', y: 10 },
    { type: 'noise', noise: { kind: '__proto__', x: 1, y: 1, radius: 5 } },
    { type: 'noise', noise: { kind: 'gun', x: 1, y: 1, radius: 1e9 } },
    { type: 'muzzle', weapon: 'constructor', sx: 1, sy: 1, x: 1, y: 1 },
    { type: 'slash', weapon: 'melee_knife', x: 1, y: 1, reach: -5 },
    { type: 'ui', ui: 'trader' },
    { type: 'reveal', id: 1, rarity: 'toString' },
    { type: 'hit', id: 1, by: 2, damage: 'x', x: { toString: 1 }, y: 1, fromX: 1, fromY: 1 },
    ...Array.from({ length: 20 }, () => ({ type: 'explode', x: 5, y: 5, radius: 3 })),
  ], 200, 200);
  const types = out.map((e) => e.type);
  assert.equal(out.find((e) => e.type === 'explode').radius, 0.5, '負的半徑被限制');
  assert.ok(!types.includes('ui'));
  assert.ok(!types.includes('muzzle'));
  assert.ok(!types.includes('hit'), '座標是物件：整個丟掉');
  assert.equal(out.filter((e) => e.type === 'noise').length, 1);
  assert.equal(out.find((e) => e.type === 'noise').noise.radius, 200);
  assert.equal(out.find((e) => e.type === 'slash').reach, 0.1);
  assert.equal(out.find((e) => e.type === 'reveal').rarity, 'common');
  assert.ok(out.filter((e) => e.type === 'explode').length <= 4);
});

test('鏡像世界：沒搜到的箱子內容、敵人身上的東西都不在加入的人電腦上；房主只送搜到的', () => {
  const mirror = createMirror(DEFAULT_SEED, 999);
  assert.ok(mirror.containers.every((c) => c.items.length === 0));
  assert.ok(mirror.entities.filter((e) => e.kind === 'npc').every((e) => e.carry.length === 0));
  const h = host();
  const a = client(h);
  a.join();
  const w = a.last('w');
  const me = h.world.byId.get(w.id);
  const c = h.world.containers.find((x) => x.tile !== undefined && x.items.length >= 2);
  me.x = me.px = c.x + 1;
  me.y = me.py = c.y;
  me.looting = c.id;
  c.revealed = 1;
  h.tick();
  const lk = a.inbox.at(-1).me.lk;
  assert.equal(lk.items.length, 1, '只送搜到的那一件');
  assert.equal(lk.count, c.items.length);
  const m2 = createMirror(w.seed, w.id);
  applySnapshot(m2, a.inbox.at(-1));
  const mc = m2.containerById.get(c.id);
  assert.equal(mc.items.length, c.items.length);
  assert.equal(mc.items[1].id, null, '後面的還不知道是什麼');
});

test('房主只送看得到的角色：牆後面、煙裡面的不送', () => {
  const h = host();
  const a = client(h);
  a.join();
  const w = a.last('w');
  const me = h.world.byId.get(w.id);
  const npc = h.world.entities.find((e) => e.kind === 'npc' && !e.dead);
  // 搬到一塊空地，敵人在 10 格外
  for (const e of h.world.entities) if (e.kind === 'npc' && e !== npc) e.dead = true;
  const map = h.world.map;
  for (let y = 100; y < 110; y++) for (let x = 100; x < 125; x++) map.setBlock(x, y, B.NONE);
  me.x = me.px = 102.5;
  me.y = me.py = 105.5;
  npc.x = npc.px = 112.5;
  npc.y = npc.py = 105.5;
  npc.state = 'idle';
  npc.stateT = 99;
  h.tick();
  assert.ok(a.inbox.at(-1).e.some((o) => o.i === npc.id), '看得到就送');
  for (let y = 100; y < 110; y++) map.setBlock(107, y, B.WALL);
  h.tick();
  assert.ok(a.inbox.at(-1).e.some((o) => o.i === npc.id), '剛被擋住：再多送 0.2 秒（不會一閃一閃）');
  for (let i = 0; i < 15; i++) h.tick();
  assert.ok(!a.inbox.at(-1).e.some((o) => o.i === npc.id), '牆後面不送');
  for (let y = 100; y < 110; y++) map.setBlock(107, y, B.NONE);
  h.world.smokes.push({ x: 107.5, y: 105.5, t: 5, dur: 25, radius: 4.5 });
  for (let i = 0; i < 15; i++) h.tick();
  assert.ok(!a.inbox.at(-1).e.some((o) => o.i === npc.id), '煙裡面不送');
  h.world.smokes.length = 0;
  // 躲在牆角只露出半個身體：看得到
  for (let y = 100; y < 106; y++) map.setBlock(107, y, B.WALL);
  npc.y = npc.py = 106.45; // 中心被牆角擋住、身體邊緣露出來
  for (let i = 0; i < 3; i++) h.tick();
  assert.ok(!lineClear(map, OPAQUE, me.x, me.y, npc.x, npc.y), '中心被擋住');
  assert.ok(a.inbox.at(-1).e.some((o) => o.i === npc.id), '露出半個身體就送');
});

test('看不到的人：聲音只送大概的位置、不說是誰；別人中彈不送從哪裡打來', () => {
  const h = host();
  const a = client(h);
  a.join();
  const me = h.world.byId.get(a.last('w').id);
  const npc = h.world.entities.find((e) => e.kind === 'npc' && !e.dead);
  for (const e of h.world.entities) if (e.kind === 'npc' && e !== npc) e.dead = true;
  const map = h.world.map;
  for (let y = 100; y < 110; y++) for (let x = 100; x < 125; x++) map.setBlock(x, y, B.NONE);
  for (let y = 100; y < 110; y++) map.setBlock(107, y, B.WALL);
  me.x = me.px = 102.5;
  me.y = me.py = 105.5;
  npc.x = npc.px = 112.5;
  npc.y = npc.py = 105.5;
  npc.state = 'idle';
  npc.stateT = 99;
  for (let i = 0; i < 15; i++) h.tick();
  h.world.events.push({ type: 'noise', noise: { id: 99999, x: 112.5, y: 105.5, radius: 30, kind: 'step', sourceId: npc.id, time: h.world.time } });
  h.world.events.push({ type: 'hit', id: npc.id, by: 12345, damage: 10, headshot: false, bounced: false, melee: false, x: 112.5, y: 105.5, fromX: 120, fromY: 105 });
  h.world.events.push({ type: 'hit', id: me.id, by: npc.id, damage: 10, headshot: false, bounced: false, melee: false, x: me.x, y: me.y, fromX: 112.5, fromY: 105.5 });
  h.tick();
  const ev = a.inbox.at(-1).ev;
  const n = ev.find((e) => e.type === 'noise' && e.noise.id === 99999);
  assert.ok(n, '聽得到');
  assert.equal(n.noise.sourceId, -1, '不說是誰');
  assert.ok(!ev.some((e) => e.type === 'hit' && e.id === npc.id), '牆後面的人中彈：不送');
  const mine = ev.find((e) => e.type === 'hit' && e.id === me.id);
  assert.ok(mine && mine.fromX === 112.5, '自己中彈：知道從哪裡打來');
});

test('鏡像世界：房主送一大堆很遠的東西，過一陣子會清掉，不會越積越多', () => {
  const mirror = createMirror(DEFAULT_SEED, 999);
  mirror.player.x = 50;
  mirror.player.y = 50;
  const piles = Array.from({ length: 600 }, (_, i) => [100000 + i, 'pile', 250, 250, 3, '', -1, 0]);
  const ents = Array.from({ length: 600 }, (_, i) => ({ i: 200000 + i, k: 'n', x: 250, y: 250, a: 0 }));
  applySnapshot(mirror, { t: 's', k: 10, tm: 1, c: piles, e: ents, me: { x: 50, y: 50 } });
  assert.ok(mirror.containers.filter((c) => c.kind === 'pile').length <= 512);
  assert.ok(mirror.entities.length <= 1024);
  // 一直送新的：數量有上限
  for (let r = 1; r <= 5; r++) {
    applySnapshot(mirror, { t: 's', k: 10, tm: 1, c: piles.map((c) => [c[0] + r * 1000, ...c.slice(1)]), e: ents.map((e) => ({ ...e, i: e.i + r * 1000 })), me: { x: 50, y: 50 } });
  }
  assert.ok(mirror.containers.filter((c) => c.kind === 'pile' || c.kind === 'corpse').length <= 512);
  assert.ok(mirror.entities.length <= 1024);
  // 房主一直送同一個步數（想讓東西永遠不被清掉）也沒用：照自己收到幾則畫面狀態來算
  for (let i = 0; i < 125; i++) applySnapshot(mirror, { t: 's', k: 10, tm: 4, c: [], e: [], me: { x: 50, y: 50 } });
  assert.equal(mirror.containers.filter((c) => c.kind === 'pile').length, 0);
  assert.equal(mirror.entities.length, 1, '只剩自己');
});

test('鏡像世界：地圖改動只接受認得的方塊、有數量上限；沒在搜的東西不會憑空多出箱子', () => {
  const mirror = createMirror(DEFAULT_SEED, 999);
  const before = Array.from(mirror.map.block.slice(0, 10));
  applySnapshot(mirror, { t: 's', k: 1, tm: 0, mp: [[0, 300], [1, -1], [2, 1.5], ['3', 1]], me: { x: 50, y: 50 } });
  assert.deepEqual(Array.from(mirror.map.block.slice(0, 10)), before, '壞掉的方塊值不套用');
  mirror.map.changes.length = 0;
  applySnapshot(mirror, { t: 's', k: 2, tm: 0, mp: Array.from({ length: 10000 }, (_, i) => [i, mirror.map.block[i] === 1 ? 0 : 1]), me: { x: 50, y: 50 } });
  assert.ok(mirror.map.changes.length <= 4096, `一次最多改 4096 格：${mirror.map.changes.length}`);
  // 房主送一個沒在搜的箱子：不建
  const n = mirror.containers.length;
  applySnapshot(mirror, { t: 's', k: 3, tm: 0, me: { x: 50, y: 50, lk: { id: 987654, kind: 'safe', x: 50, y: 50, revealed: 1, items: [{ id: 'loot_goldbar', n: 1, uid: 1 }] } } });
  assert.equal(mirror.containers.length, n);
  // 揮刀的武器：物件、陣列都不行（不會丟例外）
  assert.equal(applySnapshot(mirror, { t: 's', k: 4, tm: 0, e: [{ i: 5000, k: 'p', x: 50, y: 50, a: 0, sw: [{ toString: 1 }, 0.1] }], me: { x: 50, y: 50 } }), true);
  assert.equal(mirror.byId.get(5000).swing, null);
});

test('鏡像世界：搜到幾件不會超過真的送來的東西（佔位的不算），背包介面不會出錯', () => {
  const mirror = createMirror(DEFAULT_SEED, 999);
  applySnapshot(mirror, { t: 's', k: 1, tm: 0, c: [[777, 'pile', 50, 50, 3, '', -1, 0]], me: { x: 50, y: 50 } });
  const pile = mirror.containerById.get(777);
  assert.equal(pile.items.length, 3);
  assert.ok(pile.items.every((it) => it && it.id === null), '只知道有幾件：佔位的東西不是 null');
  assert.equal(pile.revealed, 0);
  applySnapshot(mirror, { t: 's', k: 2, tm: 0, me: { x: 50, y: 50, lt: 777, lk: { id: 777, kind: 'pile', x: 50, y: 50, revealed: 3, count: 3, items: [{ id: 'loot_goldbar', n: 1, uid: 1 }] } } });
  assert.equal(pile.revealed, 1, '只送來 1 件：最多算搜到 1 件');
});

test('加入的人 15 秒完全沒消息（連線斷了）：房主請他離開，角色不會留在地圖上；有送「我還在」就不會', async () => {
  const { SILENT_KICK } = await import('../src/net/protocol.js');
  const h = host();
  const a = client(h);
  const b = client(h);
  a.join('A');
  b.join('B');
  const ida = a.last('w').id;
  for (let i = 0; i < SILENT_KICK * SIM_HZ + 5; i++) {
    if (i % SIM_HZ === 0) b.say({ t: 'p' });
    h.tick();
  }
  assert.ok(a.closed, 'A 斷線了');
  assert.ok(!h.world.byId.get(ida), 'A 的角色拿掉了');
  assert.ok(!b.closed, 'B 有送「我還在」');
});
