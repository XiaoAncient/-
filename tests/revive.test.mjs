import test from 'node:test';
import assert from 'node:assert/strict';
import { GameHost } from '../src/net/host.js';
import { dealDamage, DOWNED } from '../src/sim/combat.js';
import { emptyInput } from '../src/sim/world.js';
import { stepWorldMulti } from '../src/sim/world.js';
import { WEAPONS } from '../src/data/items.js';
import { GAME_VERSION, SIM_HZ } from '../src/config.js';

// 合作模式的倒地、扶起；同一局重新進來換出生點

const CODE = '123456';
function room(mode = 'coop') {
  const host = new GameHost({ seed: 5, code: CODE, mode });
  const join = (name) => {
    const sess = host.connect(() => {}, () => {});
    host.hello(sess, { t: 'hello', v: GAME_VERSION, code: CODE, name });
    return sess;
  };
  const step = (inputs = new Map(), n = 1) => {
    for (let i = 0; i < n; i++) stepWorldMulti(host.world, inputs);
  };
  return { host, join, step };
}
const near = (a, b) => {
  b.x = b.px = a.x + 0.8;
  b.y = b.py = a.y;
};

test('出生點：同一個人在同一局死掉（或撤離）後再進來，換一個沒用過的出生點', () => {
  for (const mode of ['coop', 'ffa']) {
    const { host, join } = room(mode);
    const first = join('小明').player;
    const spot = (p) => host.world.mapDef.spawns.findIndex((s) => Math.hypot(s.x + 0.5 - p.x, s.y + 0.5 - p.y) < 4);
    const used = new Set([spot(first)]);
    first.dead = true;
    for (let k = 0; k < 3; k++) {
      const again = join('小明').player;
      const i = spot(again);
      assert.ok(!used.has(i), `${mode}：第 ${k + 2} 次進來又在同一個出生點（${i}）`);
      used.add(i);
      again.dead = true;
    }
  }
});

test('合作模式：倒地、扶起的流程', () => {
  const { host, join, step } = room();
  const a = join('A').player;
  const b = join('B').player;
  near(a, b);
  const npc = host.world.entities.find((e) => e.kind === 'npc');
  dealDamage(host.world, b, 1000, npc, WEAPONS.pistol_old);
  assert.ok(b.downed && !b.dead, '倒地，不是死');
  assert.equal(b.hp, 0);
  const hold = { ...emptyInput(), interactHeld: true };
  step(new Map([[a.id, hold]]), Math.round(SIM_HZ * DOWNED.revive * 0.4));
  assert.ok(b.downed.revive > 0.3 && b.downed.revive < 0.5, '扶到一半');
  step(new Map(), 1); // 放開
  assert.equal(b.downed.revive, 0, '放開就重來');
  step(new Map([[a.id, hold]]), Math.round(SIM_HZ * (DOWNED.revive + 0.2)));
  assert.equal(b.downed, null, '扶起來了');
  assert.equal(b.hp, DOWNED.hp);
});

test('合作模式：倒地時再受傷就死；30 秒沒人扶就死；隊友都不在了也直接死；各自為戰直接死', () => {
  const { host, join, step } = room();
  const a = join('A').player;
  const b = join('B').player;
  const npc = host.world.entities.find((e) => e.kind === 'npc');
  dealDamage(host.world, b, 1000, npc, WEAPONS.pistol_old);
  assert.ok(b.downed);
  dealDamage(host.world, b, 5, npc, WEAPONS.pistol_old);
  assert.ok(b.dead, '倒地時再受傷：死');
  const c = join('C').player;
  dealDamage(host.world, c, 1000, npc, WEAPONS.pistol_old);
  assert.ok(c.downed);
  step(new Map(), Math.round(SIM_HZ * (DOWNED.time + 0.5)));
  assert.ok(c.dead, '30 秒沒人扶：死');
  // 最後一個活著的人倒下：沒人能扶，直接死
  dealDamage(host.world, a, 1000, npc, WEAPONS.pistol_old);
  assert.ok(a.dead && !a.downed, '沒有隊友了：直接死');
  // 各自為戰：直接死
  const ffa = room('ffa');
  const x = ffa.join('X').player;
  ffa.join('Y');
  dealDamage(ffa.host.world, x, 1000, npc, WEAPONS.pistol_old);
  assert.ok(x.dead && !x.downed);
});

test('合作模式：敵人不打倒地的人；倒地時不能撤離、只能慢慢爬', async () => {
  const { pickTarget } = await import('../src/sim/ai.js');
  const { host, join, step } = room();
  const a = join('A').player;
  const b = join('B').player;
  const npc = host.world.entities.find((e) => e.kind === 'npc');
  dealDamage(host.world, b, 1000, npc, WEAPONS.pistol_old);
  npc.targetId = b.id;
  npc.x = npc.px = b.x + 2;
  npc.y = npc.py = b.y;
  npc.angle = Math.PI;
  assert.notEqual(pickTarget(host.world, npc).p, b, '不把倒地的人當目標');
  const x0 = b.x;
  step(new Map([[b.id, { ...emptyInput(), moveX: 1 }]]), SIM_HZ);
  const crawled = b.x - x0;
  assert.ok(crawled > 0 && crawled < 1.2, `慢慢爬：${crawled}`);
  void a;
});

test('連線：倒地的狀態會送給大家（自己的剩幾秒、別人的外觀、小地圖紅點）', async () => {
  const { createMirror, applySnapshot } = await import('../src/net/client.js');
  const host = new GameHost({ seed: 5, code: CODE, mode: 'coop' });
  const sessOf = (name) => {
    const s = host.connect(() => {}, () => {});
    host.hello(s, { t: 'hello', v: GAME_VERSION, code: CODE, name });
    return s;
  };
  const a = sessOf('A');
  const b = sessOf('B');
  b.player.x = b.player.px = a.player.x + 1;
  b.player.y = b.player.py = a.player.y;
  const npc = host.world.entities.find((e) => e.kind === 'npc');
  dealDamage(host.world, b.player, 1000, npc, WEAPONS.pistol_old);
  const mb = createMirror(5, b.player.id);
  mb.coop = true;
  applySnapshot(mb, host.snapshot(b, [], []));
  assert.ok(mb.player.downed && mb.player.downed.t > 25, '自己知道倒地、剩幾秒');
  const ma = createMirror(5, a.player.id);
  ma.coop = true;
  applySnapshot(ma, host.snapshot(a, [], []));
  assert.ok(ma.byId.get(b.player.id)?.downed, '隊友看得到他倒地');
  assert.equal(ma.mates.find((m) => m.id === b.player.id).down, true, '小地圖紅點');
});

test('觀戰：死掉之後看還活著的人（畫面狀態用他的位置）；還活著不能觀戰；房主送來的觀戰資料會檢查', async () => {
  const { createMirror, applySnapshot } = await import('../src/net/client.js');
  const host = new GameHost({ seed: 5, code: CODE, mode: 'ffa' });
  const sessOf = (name) => {
    const s = host.connect(() => {}, () => {});
    host.hello(s, { t: 'hello', v: GAME_VERSION, code: CODE, name });
    return s;
  };
  const a = sessOf('A');
  const b = sessOf('B');
  const c = sessOf('C');
  host.message(a, JSON.stringify({ t: 'watch', dir: 0 }));
  assert.equal(host.snapshot(a, [], []).wv, undefined, '活著不能觀戰');
  a.player.dead = true;
  host.message(a, JSON.stringify({ t: 'watch', dir: 0 }));
  const s1 = host.snapshot(a, [], []);
  assert.equal(s1.wv[0], b.player.id, '看第一個活著的人');
  host.message(a, JSON.stringify({ t: 'watch', dir: 1 }));
  assert.equal(host.snapshot(a, [], []).wv[0], c.player.id, '換下一個');
  // 正在看的人死了：自動換人
  c.player.dead = true;
  assert.equal(host.snapshot(a, [], []).wv[0], b.player.id);
  // 畫面狀態以正在看的人為中心：他自己會在角色清單裡
  const snap = host.snapshot(a, [], []);
  assert.ok(snap.e.some((e) => e.i === b.player.id));
  const m = createMirror(5, a.player.id);
  applySnapshot(m, snap);
  assert.equal(m.watch.id, b.player.id);
  applySnapshot(m, { t: 's', k: 2, wv: ['x', 1e9, -5, '<b>'.repeat(30), 'yes'] });
  assert.equal(m.watch, null, '格式不對就不用');
  applySnapshot(m, { t: 's', k: 3, wv: [7, 1e9, -5, 'x'.repeat(30), 1] });
  assert.ok(m.watch.hp <= 999 && m.watch.max >= 1 && m.watch.name.length <= 12);
});
