import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { sanitizeInput } from '../src/sim/player.js';
import { mergeInputs, holdInput } from '../src/net/protocol.js';
import { GameHost } from '../src/net/host.js';
import { cleanEvents } from '../src/net/events.js';
import { PING } from '../src/sim/ping.js';
import { Pings } from '../src/render/pings.js';
import { dealDamage, DOWNED, reviveTime } from '../src/sim/combat.js';
import { WEAPONS } from '../src/data/items.js';
import { GAME_VERSION, SIM_HZ } from '../src/config.js';

// 0.38：標記（滑鼠中鍵）、拉人 3 秒

const pingsOf = (world) => world.events.filter((e) => e.type === 'ping');

test('標記：送出的標記變成事件（誰、哪一種、在哪裡），座標限制在地圖裡；太快連按只算一次；壞掉的不理', () => {
  const world = createWorld(3);
  const p = world.player;
  stepWorld(world, { ...emptyInput(), ping: { k: 'warn', x: p.x + 3, y: p.y } });
  let list = pingsOf(world);
  assert.equal(list.length, 1);
  assert.deepEqual({ id: list[0].id, k: list[0].k, x: list[0].x }, { id: p.id, k: 'warn', x: p.x + 3 });
  // 馬上又按：太快了，不算
  stepWorld(world, { ...emptyInput(), ping: { k: 'help', x: p.x, y: p.y } });
  assert.equal(pingsOf(world).length, 1);
  for (let i = 0; i < Math.ceil(PING.cd * SIM_HZ); i++) stepWorld(world, emptyInput());
  // 地圖外面：拉回地圖邊上
  stepWorld(world, { ...emptyInput(), ping: { k: 'loot', x: -500, y: 1e9 } });
  list = pingsOf(world);
  assert.equal(list.length, 2);
  assert.equal(list[1].x, 0);
  assert.equal(list[1].y, world.map.h);
  // 壞掉的：不認得的種類、不是數字
  for (const bad of [{ k: 'nuke', x: 1, y: 1 }, { k: 'spot', x: NaN, y: 1 }, { k: 'spot', x: '1', y: 1 }, 'spot', { k: { toString: 1 }, x: 1, y: 1 }]) {
    assert.equal(sanitizeInput({ ping: bad }).ping, null);
  }
  // 連線的輸入合併：「剛按下」的標記不會被下一個輸入蓋掉，也不會一直重複
  const a = { ...sanitizeInput({ ping: { k: 'ask', x: 1, y: 2 } }) };
  const merged = mergeInputs(a, sanitizeInput({}));
  assert.deepEqual(merged.ping, { k: 'ask', x: 1, y: 2 });
  assert.equal(holdInput(merged).ping, null);
});

test('標記：倒地的時候也可以標記（叫人來救）', () => {
  const world = createWorld(3);
  const p = world.player;
  p.downed = { t: 30, revive: 0 };
  stepWorld(world, { ...emptyInput(), ping: { k: 'help', x: p.x, y: p.y } });
  assert.equal(pingsOf(world).length, 1);
});

function room(mode) {
  const host = new GameHost({ seed: 5, code: '123456', mode });
  const join = (name) => {
    const msgs = [];
    const sess = host.connect((t) => msgs.push(JSON.parse(t)), () => {});
    host.message(sess, JSON.stringify({ t: 'hello', v: GAME_VERSION, code: '123456', name }));
    const w = msgs.find((m) => m.t === 'w');
    return { sess, msgs, player: host.world.byId.get(w.id) };
  };
  return { host, join };
}
const gotPing = (msgs) => msgs.filter((m) => m.t === 's').flatMap((m) => m.ev).filter((e) => e.type === 'ping');

test('連線：合作的時候隊友看得到你的標記（很遠也看得到）；各自為戰只有自己看得到', () => {
  for (const mode of ['coop', 'ffa']) {
    const { host, join } = room(mode);
    const a = join('小明');
    const b = join('阿華');
    b.player.x = b.player.px = a.player.x + 50; // 很遠
    host.message(a.sess, JSON.stringify({ t: 'in', i: { ...emptyInput(), ping: { k: 'warn', x: a.player.x + 2, y: a.player.y } } }));
    host.tick();
    const mine = gotPing(a.msgs);
    assert.equal(mine.length, 1, `${mode}：自己看得到`);
    assert.equal(mine[0].name, '小明');
    assert.equal(gotPing(b.msgs).length, mode === 'coop' ? 1 : 0, `${mode}：別人${mode === 'coop' ? '看得到' : '看不到'}`);
  }
  // 加入的那一邊照表檢查：種類要認得、座標要是數字、名字照名字的規則清理
  const ev = cleanEvents([
    { type: 'ping', id: 3, name: '小明', k: 'help', x: 5, y: 6 },
    { type: 'ping', id: 3, name: '小明', k: 'nuke', x: 5, y: 6 },
    { type: 'ping', id: 3, name: { a: 1 }, k: 'spot', x: 'x', y: 6 },
    { type: 'ping', id: 3, name: '‮壞人', k: 'spot', x: 1, y: 2 },
  ], 96, 76);
  assert.equal(ev.length, 2);
  assert.equal(ev[0].k, 'help');
  assert.equal(ev[1].name, '壞人');
});

test('標記的畫面：每個人最多 3 個（再標拿掉最舊的）；同一個地方再標一次同一種＝收回，換一種＝換掉；時間到就消失', () => {
  const world = { player: { id: 1 } };
  const pings = new Pings();
  const ping = (k, x, id = 1) => pings.handle([{ type: 'ping', id, name: '阿華', k, x, y: 0 }], world);
  ping('spot', 0);
  ping('warn', 10);
  ping('help', 20);
  ping('loot', 30);
  assert.deepEqual(pings.list.map((q) => q.k), ['warn', 'help', 'loot']);
  ping('ask', 10.5); // 換掉
  assert.deepEqual(pings.list.map((q) => q.k).sort(), ['ask', 'help', 'loot']);
  ping('ask', 10.4); // 收回
  assert.deepEqual(pings.list.map((q) => q.k).sort(), ['help', 'loot']);
  ping('spot', 0, 2); // 別人的：寫名字
  assert.equal(pings.list.at(-1).name, '阿華');
  assert.equal(pings.list[0].name, '');
  pings.handle([{ type: 'ping', id: 2, k: 'bogus', x: 0, y: 0 }], world);
  assert.equal(pings.list.length, 3);
  pings.update(16);
  assert.equal(pings.list.length, 0);
});

test('拉人：合作按住 E 3 秒扶起來（殭屍模式的自救飲料再快一倍）', () => {
  assert.equal(DOWNED.revive, 3);
  assert.equal(reviveTime({ perks: ['revive'] }), 1.5);
  const { host, join } = room('coop');
  const a = join('A').player;
  const b = join('B').player;
  b.x = b.px = a.x + 0.8;
  b.y = b.py = a.y;
  const npc = host.world.entities.find((e) => e.kind === 'npc');
  dealDamage(host.world, b, 1000, npc, WEAPONS.pistol_old);
  assert.ok(b.downed);
  const hold = new Map([[a.id, { ...emptyInput(), interactHeld: true }]]);
  for (let i = 0; i < Math.round(SIM_HZ * 2.8); i++) stepWorldMulti(host.world, hold);
  assert.ok(b.downed, '2.8 秒還沒好');
  for (let i = 0; i < Math.round(SIM_HZ * 0.4); i++) stepWorldMulti(host.world, hold);
  assert.equal(b.downed, null, '3 秒扶起來了');
});
