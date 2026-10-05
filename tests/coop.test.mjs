import test from 'node:test';
import assert from 'node:assert/strict';
import { GameHost } from '../src/net/host.js';
import { createMirror, applySnapshot } from '../src/net/client.js';
import { dealDamage, FRIENDLY_FIRE } from '../src/sim/combat.js';
import { WEAPONS } from '../src/data/items.js';
import { GAME_VERSION } from '../src/config.js';

// 合作模式：同一間房的人全部是隊友，打到隊友傷害減半，小地圖上看得到隊友

const CODE = '123456';
function room(mode) {
  const host = new GameHost({ seed: 5, code: CODE, mode });
  const join = (name) => {
    const inbox = [];
    const sess = host.connect((t) => inbox.push(JSON.parse(t)), () => {});
    host.hello(sess, { t: 'hello', v: GAME_VERSION, code: CODE, name });
    sess.inbox = inbox;
    return sess;
  };
  return { host, join };
}

test('合作模式：打到隊友傷害減半；各自為戰照算；自己的手榴彈炸到自己照算', () => {
  for (const [mode, k] of [['coop', FRIENDLY_FIRE], ['ffa', 1]]) {
    const { host, join } = room(mode);
    const a = join('A').player;
    const b = join('B').player;
    b.hp = b.maxHp = 1000;
    b.armor = null;
    dealDamage(host.world, b, 40, a, WEAPONS.pistol_old);
    assert.equal(1000 - b.hp, 40 * k, mode);
    a.hp = a.maxHp = 1000;
    dealDamage(host.world, a, 40, a, WEAPONS.pistol_old);
    assert.equal(1000 - a.hp, 40, `${mode}：自己打到自己`);
    // 敵人打玩家：不受影響
    const npc = host.world.entities.find((e) => e.kind === 'npc');
    b.hp = 1000;
    dealDamage(host.world, b, 40, npc, WEAPONS.pistol_old);
    assert.equal(1000 - b.hp, 40, `${mode}：敵人打的照算`);
  }
});

test('合作模式：房間資訊、歡迎訊息寫著合作；畫面狀態裡有隊友的位置（各自為戰沒有）', () => {
  const { host, join } = room('coop');
  const a = join('A');
  const b = join('B');
  assert.equal(a.inbox.find((m) => m.t === 'w').coop, true);
  const snap = host.snapshot(a, [], []);
  assert.deepEqual(snap.mates.map((m) => m[0]), [b.player.id], '只有隊友，不含自己');
  const mirror = createMirror(5, a.player.id);
  mirror.coop = true;
  applySnapshot(mirror, snap);
  assert.equal(mirror.mates.length, 1);
  assert.ok(Math.abs(mirror.mates[0].x - b.player.x) < 0.01);
  // 隊友死了就不送
  b.player.dead = true;
  assert.equal(host.snapshot(a, [], []).mates.length, 0);
  // 各自為戰：沒有隊友的位置
  const ffa = room('ffa');
  const c = ffa.join('C');
  ffa.join('D');
  assert.equal(ffa.host.snapshot(c, [], []).mates, undefined);
  assert.notEqual(c.inbox.find((m) => m.t === 'w').coop, true);
});

test('合作模式：加入的人不相信房主送來的隊友位置（格式不對、超出地圖的不要；不是合作模式也不要）', () => {
  const mirror = createMirror(5, 1);
  mirror.coop = true;
  const s = { t: 's', k: 1, mates: [[2, 10, 10], ['x', 1, 1], [3, NaN, 1], [4, -5, 3], [5, 1e9, 3], 'bad', [6, 20, 20], ...Array(20).fill([7, 1, 1])] };
  applySnapshot(mirror, s);
  assert.deepEqual(mirror.mates.map((m) => m.id), [2, 6, 7], '最多看前 8 筆，壞的丟掉');
  const solo = createMirror(5, 1);
  applySnapshot(solo, s);
  assert.equal(solo.mates.length, 0, '不是合作模式：不畫隊友');
});

test('合作模式：大家在同一個出生點出生（彼此錯開，不會疊在一起）；各自為戰還是分開', () => {
  const { host, join } = room('coop');
  const ps = ['A', 'B', 'C', 'D'].map((n) => join(n).player);
  for (const p of ps) for (const q of ps) {
    if (p === q) continue;
    const d = Math.hypot(p.x - q.x, p.y - q.y);
    assert.ok(d <= 5, `隊友離太遠：${d}`);
    assert.ok(d >= 0.9, '不會疊在一起');
  }
  for (const p of ps) assert.equal(host.world.map.isSolid(Math.floor(p.x), Math.floor(p.y)), false, '不會卡在牆裡');
  const ffa = room('ffa');
  const a = ffa.join('A').player;
  const b = ffa.join('B').player;
  assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > 30, '各自為戰：離很遠');
});
