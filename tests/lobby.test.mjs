import test from 'node:test';
import assert from 'node:assert/strict';
import { GameHost } from '../src/net/host.js';
import { cleanLobby } from '../src/net/client.js';
import { LOBBY_AUTO_START, SILENT_KICK, NEXT_RAID_DELAY } from '../src/net/protocol.js';
import { raidTime } from '../src/sim/raid.js';
import { GAME_VERSION, SIM_HZ } from '../src/config.js';

// 大廳：加入的人先在大廳按「準備好」；房主（有密碼的人）在大家都準備好之後按開始；沒有房主時大家都準備好就倒數自動開始

const CODE = '123456';
const KEY = 'k'.repeat(32);
function room(opts = {}) {
  const host = new GameHost({ seed: 5, code: CODE, lobby: true, hostKey: KEY, ...opts });
  const join = (name, extra = {}) => {
    const c = { inbox: [], closed: false };
    c.sess = host.connect((t) => c.inbox.push(JSON.parse(t)), () => (c.closed = true));
    c.say = (m) => host.message(c.sess, JSON.stringify(m));
    c.say({ t: 'hello', v: GAME_VERSION, code: CODE, name, ...extra });
    c.last = (t) => [...c.inbox].reverse().find((m) => m.t === t);
    return c;
  };
  const tick = (n = 1) => {
    for (let i = 0; i < n; i++) host.tick();
  };
  return { host, join, tick };
}

test('大廳：加入的人先在大廳等，遊戲不跑、時間不算；房主看得到大家準備好了沒', () => {
  const { host, join, tick } = room();
  const a = join('房主', { hostKey: KEY });
  const b = join('小明');
  tick(3);
  assert.equal(a.sess.stage, 'lobby');
  assert.equal(a.sess.player, null, '還沒進去');
  assert.equal(host.world.time, 0, '時間不算');
  const la = a.last('lobby');
  assert.equal(la.isHost, true);
  assert.equal(la.canStart, false, '還沒人準備好');
  assert.deepEqual(la.players.map((q) => [q.name, q.host, q.you === true]), [['房主', true, true], ['小明', false, false]]);
  assert.equal(b.last('lobby').isHost, false, '沒有密碼的不是房主');
  assert.equal(b.last('w'), undefined);
});

test('大廳：大家都準備好房主才能開始；不是房主按開始沒用；開始後大家一起進去，晚到的直接進去', () => {
  const { host, join, tick } = room();
  const a = join('房主', { hostKey: KEY });
  const b = join('小明', { hostKey: 'wrong'.repeat(8) });
  a.say({ t: 'ready', on: true });
  a.say({ t: 'start' });
  tick();
  assert.equal(host.phase, 'lobby', '小明還沒準備好');
  b.say({ t: 'ready', on: true });
  b.say({ t: 'start' });
  tick();
  assert.equal(host.phase, 'lobby', '小明不是房主');
  assert.equal(a.last('lobby').canStart, true);
  a.say({ t: 'start' });
  assert.equal(host.phase, 'raid');
  assert.ok(a.last('w') && b.last('w'), '大家都進去了');
  tick(10);
  assert.ok(host.world.time > 0, '開始算時間');
  const c = join('晚到');
  assert.ok(c.last('w'), '開始後晚到的人直接進去');
});

test('大廳：沒有房主在（伺服器.bat）時，大家都準備好就倒數自動開始；有人取消就重新倒數', () => {
  const { host, join, tick } = room({ hostKey: null });
  const a = join('A');
  const b = join('B');
  a.say({ t: 'ready', on: true });
  b.say({ t: 'ready', on: true });
  tick(SIM_HZ * 2);
  assert.equal(host.phase, 'lobby', '還在倒數');
  assert.ok(a.last('lobby').countdown > 0 && a.last('lobby').auto);
  b.say({ t: 'ready', on: false });
  tick(SIM_HZ * LOBBY_AUTO_START);
  assert.equal(host.phase, 'lobby', '有人取消：不開始');
  b.say({ t: 'ready', on: true });
  for (let i = 0; i < LOBBY_AUTO_START * 2 + 2; i++) {
    a.say({ t: 'p' });
    b.say({ t: 'p' });
    tick(SIM_HZ / 2);
  }
  assert.equal(host.phase, 'raid', '倒數完自動開始');
  assert.ok(a.last('w') && b.last('w'));
});

test('大廳：時間到這一局結束後回到大廳；大廳裡太久沒回應會被請出去', () => {
  const { host, join, tick } = room();
  const a = join('房主', { hostKey: KEY });
  a.say({ t: 'ready', on: true });
  a.say({ t: 'start' });
  host.world.time = raidTime(host.world) + NEXT_RAID_DELAY;
  tick();
  assert.equal(host.phase, 'lobby', '回到大廳');
  assert.equal(a.last('end').reason, 'raid');
  const b = join('小明');
  tick(SIM_HZ * (SILENT_KICK + 1));
  assert.equal(b.closed, true, '沒有回應：請出去');
});

test('大廳：亂送的訊息不會出事；加入的人不相信房主送來的大廳狀態', () => {
  const { host, join, tick } = room();
  const a = join('A');
  a.say({ t: 'ready', on: 'yes' });
  tick();
  assert.equal(a.sess.ready, false, '不是 true 就當沒準備');
  a.say({ t: 'in', i: {} }); // 大廳裡不能送操作
  a.say({ t: 'start' });
  tick();
  assert.equal(host.phase, 'lobby');
  const l = cleanLobby({ players: [{ name: '<b>x</b>'.repeat(20), ready: 1, host: 'yes' }, null, 5, ...Array(20).fill({ name: 'p' })], countdown: 1e9, isHost: 'true', mode: 'x', map: '__proto__' });
  assert.ok(l.players.length <= 8);
  assert.ok(l.players[0].name.length <= 12);
  assert.equal(l.players[0].ready, false);
  assert.equal(l.players[0].host, false);
  assert.equal(l.countdown, 60);
  assert.equal(l.isHost, false);
  assert.equal(l.mode, 'ffa');
});
